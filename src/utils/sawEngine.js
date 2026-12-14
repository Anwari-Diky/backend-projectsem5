/**
 * SAW (Simple Additive Weighting) Calculation Engine
 * Conforming strictly to SOT/PRD.md Section 6 and SOT/IMPLEMENTATION_PLAN.md.
 */

/**
 * Categorizes a preference value V into priority bands.
 * Using 2-decimal rounded classification as specified in PRD 6.4:
 * V <= 0.39 -> Rendah
 * 0.40 - 0.69 -> Sedang
 * >= 0.70 -> Tinggi
 *
 * @param {number} preferenceValue
 * @returns {'Rendah' | 'Sedang' | 'Tinggi'}
 */
export const getPriorityBand = (preferenceValue) => {
  const rounded = Math.round(preferenceValue * 100) / 100;
  if (rounded >= 0.70) return 'Tinggi';
  if (rounded >= 0.40) return 'Sedang';
  return 'Rendah';
};

/**
 * Determines decision recommendation and rationale based on SOT/PRD.md Section 6.5.
 *
 * @param {object} params
 * @param {string} params.priorityBand - 'Rendah' | 'Sedang' | 'Tinggi'
 * @param {object} params.rawScores - { C1, C2, C3, C4, C5, C6, C7 }
 * @returns {{ recommendation: string, reason: string }}
 */
export const getRecommendation = ({ priorityBand, rawScores }) => {
  const c1 = rawScores.C1 || 0;
  const c5 = rawScores.C5 || 0;
  const c6 = rawScores.C6 || 0;
  const c7 = rawScores.C7 || 0;

  // Rule 1: Kandidat Upgrade/Penggantian jika C7 <= 2 ATAU (C1 >= 4 dan C6 <= 2)
  if (c7 <= 2 || (c1 >= 4 && c6 <= 2)) {
    return {
      recommendation: 'Kandidat Upgrade/Penggantian',
      reason: 'Kelayakan perbaikan rendah atau kerusakan tinggi dengan suku cadang sulit tersedia.',
    };
  }

  // Rule 2: Perlu Diperbaiki — Prioritas Tinggi jika kategori Tinggi dan aturan 1 tidak aktif
  if (priorityBand === 'Tinggi') {
    return {
      recommendation: 'Perlu Diperbaiki — Prioritas Tinggi',
      reason: 'Skor prioritas tinggi dan tidak memenuhi aturan kandidat upgrade.',
    };
  }

  // Rule 3: Perlu Diperbaiki — Terjadwal jika kategori Sedang, C1 >= 3, dan C7 >= 3
  if (priorityBand === 'Sedang' && c1 >= 3 && c7 >= 3) {
    return {
      recommendation: 'Perlu Diperbaiki — Terjadwal',
      reason: 'Skor sedang, kerusakan sedang/berat, dan masih layak diperbaiki.',
    };
  }

  // Rule 4: Layak Digunakan / Pantau Rutin jika kategori Rendah, C1 <= 2, dan C5 <= 2
  if (priorityBand === 'Rendah' && c1 <= 2 && c5 <= 2) {
    return {
      recommendation: 'Layak Digunakan / Pantau Rutin',
      reason: 'Kondisi perangkat relatif baik dan dampak terhadap kegiatan rendah.',
    };
  }

  // Rule 5: Fallback — Perlu Pemeriksaan Lanjutan
  return {
    recommendation: 'Perlu Pemeriksaan Lanjutan',
    reason: 'Kombinasi nilai belum memenuhi aturan rekomendasi lain.',
  };
};

/**
 * Computes SAW normalization, preference values, ranking, and recommendations.
 *
 * @param {object} options
 * @param {Array<object>} options.criteria - Array of { key, name, type, weight }
 * @param {Array<object>} options.alternatives - Array of { device_id, device_code, device_name, assessment_id, scores: { [key]: number } }
 * @returns {object} { results, criteriaSnapshot, weightsSnapshot }
 */
export const computeSAW = ({ criteria, alternatives }) => {
  if (!criteria || criteria.length === 0) {
    throw new Error('Kriteria SAW tidak boleh kosong');
  }
  if (!alternatives || alternatives.length === 0) {
    throw new Error('Daftar alternatif perangkat tidak boleh kosong');
  }

  // Verify weights sum to 1.00
  const totalWeight = criteria.reduce((sum, c) => sum + parseFloat(c.weight), 0);
  const roundedTotalWeight = Math.round(totalWeight * 100000) / 100000;
  if (Math.abs(roundedTotalWeight - 1.0) >= 0.0001) {
    throw new Error(`Total bobot kriteria harus tepat 1,00. Total saat ini: ${roundedTotalWeight}`);
  }

  // 1. Find Max for Benefit criteria, and Min for Cost criteria
  const extremeValues = {};
  for (const c of criteria) {
    const values = alternatives.map((alt) => alt.scores[c.key] ?? 0);
    if (c.type === 'benefit') {
      extremeValues[c.key] = Math.max(...values);
    } else if (c.type === 'cost') {
      extremeValues[c.key] = Math.min(...values);
    }
  }

  // 2. Normalization & Preference Value Calculation
  const evaluated = alternatives.map((alt) => {
    const normalized = {};
    let preferenceValue = 0;

    for (const c of criteria) {
      const x = alt.scores[c.key] ?? 0;
      const weight = parseFloat(c.weight);
      let r = 0;

      if (c.type === 'benefit') {
        const maxVal = extremeValues[c.key];
        r = maxVal > 0 ? x / maxVal : 0;
      } else if (c.type === 'cost') {
        const minVal = extremeValues[c.key];
        // PRD 6.2 zero-cost handling:
        // If all cost values are 0: r = 1.0
        // If minVal === 0 and positive values exist: x === 0 gets 1.0, positive x gets 0.0
        if (minVal === 0) {
          const allZero = alternatives.every((a) => (a.scores[c.key] ?? 0) === 0);
          if (allZero) {
            r = 1.0;
          } else {
            r = x === 0 ? 1.0 : 0.0;
          }
        } else {
          // Standard cost: min(x) / x
          r = x > 0 ? minVal / x : 1.0;
        }
      }

      normalized[c.key] = r;
      preferenceValue += weight * r;
    }

    const priorityBand = getPriorityBand(preferenceValue);
    const { recommendation, reason } = getRecommendation({
      priorityBand,
      rawScores: alt.scores,
    });

    return {
      device_id: alt.device_id,
      device_code: alt.device_code,
      device_name: alt.device_name,
      assessment_id: alt.assessment_id,
      raw_scores: alt.scores,
      normalized_values: normalized,
      preference_value: preferenceValue,
      display_score: Math.round(preferenceValue * 100) / 100,
      priority_band: priorityBand,
      recommendation,
      recommendation_reason: reason,
    };
  });

  // 3. Deterministic Ranking
  // Sort primarily by preference_value DESC, tie-break by device_code ASC
  evaluated.sort((a, b) => {
    const diff = b.preference_value - a.preference_value;
    if (Math.abs(diff) > 1e-9) {
      return diff;
    }
    return String(a.device_code).localeCompare(String(b.device_code));
  });

  // Assign ranks
  let currentRank = 1;
  const results = evaluated.map((item, index) => {
    if (index > 0) {
      const prev = evaluated[index - 1];
      if (Math.abs(prev.preference_value - item.preference_value) > 1e-9) {
        currentRank = index + 1;
      }
    }
    return {
      ...item,
      rank_position: currentRank,
    };
  });

  // Create snapshots for audit trail
  const criteriaSnapshot = criteria.map((c) => ({
    key: c.key,
    name: c.name,
    type: c.type,
    weight: parseFloat(c.weight),
  }));

  const weightsSnapshot = {};
  criteria.forEach((c) => {
    weightsSnapshot[c.key] = parseFloat(c.weight);
  });

  return {
    results,
    criteriaSnapshot,
    weightsSnapshot,
  };
};
