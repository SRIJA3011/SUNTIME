/**
 * Weekly Challenges System for SUNTIME
 * Generates rotating weekly challenges based on the current week number.
 */

const CHALLENGE_POOL = [
    // Session-based
    { id: 'sessions_3', emoji: '☀️', title: '3 Sun Sessions', description: 'Complete 3 sun sessions this week', type: 'sessions', target: 3 },
    { id: 'sessions_5', emoji: '🔥', title: '5 Sun Sessions', description: 'Complete 5 sun sessions this week', type: 'sessions', target: 5 },
    { id: 'sessions_7', emoji: '⚡', title: 'Daily Sun', description: 'Complete a session every day this week', type: 'sessions', target: 7 },

    // Score-based
    { id: 'optimal_3', emoji: '🎯', title: '3 Optimal Days', description: 'Get 3 optimal exposure scores (40-100)', type: 'optimal', target: 3 },
    { id: 'optimal_5', emoji: '✨', title: '5 Optimal Days', description: 'Get 5 optimal exposure scores this week', type: 'optimal', target: 5 },
    { id: 'no_excess', emoji: '🛡️', title: 'Safe Week', description: 'No excessive exposure this week', type: 'noExcess', target: 7 },

    // Duration-based
    { id: 'minutes_30', emoji: '⏱️', title: '30 Minutes', description: 'Accumulate 30 min of sun exposure', type: 'minutes', target: 30 },
    { id: 'minutes_60', emoji: '⏰', title: 'Hour of Sun', description: 'Accumulate 60 min of sun exposure', type: 'minutes', target: 60 },
    { id: 'minutes_120', emoji: '🌅', title: 'Golden Hours', description: 'Accumulate 120 min of sun exposure', type: 'minutes', target: 120 },

    // Streak-based
    { id: 'streak_3', emoji: '🔗', title: '3-Day Streak', description: 'Maintain a 3-day session streak', type: 'streak', target: 3 },
    { id: 'streak_5', emoji: '💪', title: '5-Day Streak', description: 'Maintain a 5-day session streak', type: 'streak', target: 5 },
    { id: 'streak_7', emoji: '🏆', title: 'Week Warrior', description: 'Maintain a 7-day session streak', type: 'streak', target: 7 },
];

/**
 * Get 3 challenges for the current week.
 * Rotates weekly using a deterministic seed.
 */
export const getWeeklyChallenges = () => {
    const weekNumber = Math.floor(Date.now() / (7 * 24 * 60 * 60 * 1000));

    // Pick one from each category for variety
    const sessionChallenges = CHALLENGE_POOL.filter(c => c.type === 'sessions');
    const scoreChallenges = CHALLENGE_POOL.filter(c => c.type === 'optimal' || c.type === 'noExcess');
    const effortChallenges = CHALLENGE_POOL.filter(c => c.type === 'minutes' || c.type === 'streak');

    return [
        sessionChallenges[weekNumber % sessionChallenges.length],
        scoreChallenges[weekNumber % scoreChallenges.length],
        effortChallenges[weekNumber % effortChallenges.length],
    ];
};

/**
 * Evaluate progress for a challenge against weekly stats.
 * @param {object} challenge - Challenge definition
 * @param {object} weekStats - { sessions, optimalDays, excessDays, totalMinutes, currentStreak }
 * @returns {object} { current, target, percent, completed }
 */
export const evaluateChallengeProgress = (challenge, weekStats) => {
    let current = 0;

    switch (challenge.type) {
        case 'sessions':
            current = weekStats.sessions || 0;
            break;
        case 'optimal':
            current = weekStats.optimalDays || 0;
            break;
        case 'noExcess':
            // For noExcess, "current" = days without excess
            current = challenge.target - (weekStats.excessDays || 0);
            if (current < 0) current = 0;
            break;
        case 'minutes':
            current = weekStats.totalMinutes || 0;
            break;
        case 'streak':
            current = weekStats.currentStreak || 0;
            break;
        default:
            current = 0;
    }

    const percent = Math.min(100, Math.round((current / challenge.target) * 100));
    const completed = current >= challenge.target;

    return { current, target: challenge.target, percent, completed };
};

/**
 * Get the start of the current week (Monday 00:00).
 */
export const getWeekStart = () => {
    const now = new Date();
    const day = now.getDay(); // 0=Sun, 1=Mon, ...
    const diff = day === 0 ? 6 : day - 1; // Adjust to Mon start
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - diff);
    monday.setHours(0, 0, 0, 0);
    return monday;
};
