/**
 * Vitamin D Calculator for SUNTIME
 * 
 * Estimates minutes of sun exposure needed for adequate Vitamin D production.
 * Based on published dermatology research:
 * - ~1000 IU Vitamin D from 10-15 min at UV 3+ for Type II skin (25% BSA exposed)
 * - Adjusted for Fitzpatrick skin type and current UV index
 * 
 * References:
 * - Holick MF. Vitamin D deficiency. N Engl J Med. 2007
 * - Webb AR. Who, what, where and when. Prog Biophys Mol Biol. 2006
 */

/**
 * Get recommended Vitamin D exposure minutes for today
 * @param {number} uvIndex - Current UV index
 * @param {number} skinType - Fitzpatrick skin type (1-6)
 * @returns {object} { minutesNeeded, dailyGoalIU, note }
 */
export const getVitDMinutesNeeded = (uvIndex, skinType) => {
    // Daily goal: 600-1000 IU for most adults (NIH recommendation)
    const dailyGoalIU = 1000;

    // At UV 0-1, Vitamin D production is negligible
    if (uvIndex < 2) {
        return {
            minutesNeeded: 0,
            dailyGoalIU,
            note: 'UV too low for meaningful Vitamin D synthesis. Consider dietary sources.',
            canProduce: false,
        };
    }

    // Base minutes for 1000 IU at UV 3 for each skin type
    // Type I-II: ~10-15 min, Type III-IV: ~15-25 min, Type V-VI: ~25-45 min
    const baseMinutesAtUV3 = {
        1: 10,
        2: 13,
        3: 18,
        4: 25,
        5: 35,
        6: 45,
    };

    const baseMinutes = baseMinutesAtUV3[skinType] || 18;

    // Adjust for UV index (inversely proportional)
    // Higher UV = less time needed
    const uvFactor = 3 / Math.max(uvIndex, 1);
    const adjustedMinutes = Math.round(baseMinutes * uvFactor);

    // Clamp between 2 and 60 minutes
    // Floor of 2 min ensures high UV still shows meaningful (but short) time
    const minutesNeeded = Math.max(2, Math.min(60, adjustedMinutes));

    return {
        minutesNeeded,
        dailyGoalIU,
        note: `~${minutesNeeded} min with arms & face exposed`,
        canProduce: true,
    };
};

/**
 * Get remaining Vitamin D minutes for today
 * @param {number} minutesNeeded - Total minutes needed
 * @param {number} todayMinutes - Minutes already completed today
 * @returns {object} { remaining, percentComplete, status }
 */
export const getVitDRemaining = (minutesNeeded, todayMinutes) => {
    if (minutesNeeded === 0) {
        return {
            remaining: 0,
            percentComplete: 0,
            status: 'unavailable',
            message: 'UV too low for Vitamin D production',
        };
    }

    const remaining = Math.max(0, minutesNeeded - todayMinutes);
    const percentComplete = Math.min(100, Math.round((todayMinutes / minutesNeeded) * 100));

    let status = 'incomplete';
    let message = `${remaining} min more needed today`;

    if (percentComplete >= 100) {
        status = 'complete';
        message = 'Daily Vitamin D goal reached! ✓';
    } else if (percentComplete >= 70) {
        status = 'almost';
        message = `Almost there! ${remaining} min remaining`;
    }

    return { remaining, percentComplete, status, message };
};

/**
 * Estimate weekly Vitamin D production (IU)
 * Based on daily exposure scores and UV levels
 * @param {Array} weeklyData - Array of { score, minutes, uvIndex } per day
 * @param {number} skinType - Fitzpatrick skin type
 * @returns {object} { weeklyIU, weeklyGoalIU, percentOfGoal }
 */
export const estimateWeeklyVitD = (weeklyData, skinType) => {
    const weeklyGoalIU = 7000; // 1000 IU/day * 7 days
    let weeklyIU = 0;

    // IU production rate per minute at UV 3 (by skin type)
    const iuPerMinAtUV3 = {
        1: 100,  // Type I produces fastest
        2: 77,
        3: 56,
        4: 40,
        5: 29,
        6: 22,
    };

    const baseRate = iuPerMinAtUV3[skinType] || 56;

    weeklyData.forEach(day => {
        if (day.minutes > 0) {
            // Effective UV factor
            const uvFactor = (day.uvIndex || 3) / 3;
            // Diminishing returns after ~15 min (skin reaches plateau)
            const effectiveMinutes = Math.min(day.minutes, 30);
            const dailyIU = effectiveMinutes * baseRate * uvFactor;
            weeklyIU += Math.round(dailyIU);
        }
    });

    // Cap at realistic maximum
    weeklyIU = Math.min(weeklyIU, 15000);

    return {
        weeklyIU,
        weeklyGoalIU,
        percentOfGoal: Math.min(100, Math.round((weeklyIU / weeklyGoalIU) * 100)),
    };
};

/**
 * Calculate Vitamin D IU produced in a single session.
 * Uses the same IU rates as estimateWeeklyVitD for consistency.
 * @param {number} durationMinutes - Session duration in minutes
 * @param {number} uvIndex - UV index during session
 * @param {number} skinType - Fitzpatrick skin type (1-6)
 * @returns {number} Estimated IU produced
 */
export const calculateSessionIU = (durationMinutes, uvIndex, skinType) => {
    // Same IU production rates as estimateWeeklyVitD
    const iuPerMinAtUV3 = { 1: 100, 2: 77, 3: 56, 4: 40, 5: 29, 6: 22 };
    const baseRate = iuPerMinAtUV3[skinType] || 56;
    const uvFactor = (uvIndex || 3) / 3;
    // Diminishing returns after ~30 min
    const effectiveMinutes = Math.min(durationMinutes, 30);
    return Math.round(effectiveMinutes * baseRate * uvFactor);
};
