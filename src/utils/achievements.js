/**
 * Achievement Badge System for SUNTIME
 * Pure function that evaluates user stats and returns earned badges.
 */

const BADGE_DEFINITIONS = [
    {
        id: 'first_ray',
        emoji: '☀️',
        title: 'First Ray',
        description: 'Completed your first sun session',
        condition: (stats) => stats.totalSessions >= 1,
        tier: 'bronze',
    },
    {
        id: 'getting_started',
        emoji: '🌱',
        title: 'Getting Started',
        description: 'Complete 5 sun sessions',
        condition: (stats) => stats.totalSessions >= 5,
        tier: 'bronze',
    },
    {
        id: 'sun_seeker',
        emoji: '🔥',
        title: 'Sun Seeker',
        description: 'Complete 10 sun sessions',
        condition: (stats) => stats.totalSessions >= 10,
        tier: 'silver',
    },
    {
        id: 'solar_warrior',
        emoji: '⚡',
        title: 'Solar Warrior',
        description: 'Complete 25 sun sessions',
        condition: (stats) => stats.totalSessions >= 25,
        tier: 'gold',
    },
    {
        id: 'sun_master',
        emoji: '👑',
        title: 'Sun Master',
        description: 'Complete 50 sun sessions',
        condition: (stats) => stats.totalSessions >= 50,
        tier: 'platinum',
    },
    {
        id: 'streak_3',
        emoji: '🔗',
        title: '3-Day Streak',
        description: 'Sun exposure 3 days in a row',
        condition: (stats) => stats.currentStreak >= 3,
        tier: 'bronze',
    },
    {
        id: 'streak_7',
        emoji: '🏆',
        title: 'Week Warrior',
        description: 'Sun exposure 7 days in a row',
        condition: (stats) => stats.currentStreak >= 7,
        tier: 'silver',
    },
    {
        id: 'streak_14',
        emoji: '💎',
        title: 'Fortnight Hero',
        description: '14-day sun streak!',
        condition: (stats) => stats.currentStreak >= 14,
        tier: 'gold',
    },
    {
        id: 'streak_30',
        emoji: '🌟',
        title: 'Monthly Legend',
        description: '30-day streak achieved!',
        condition: (stats) => stats.currentStreak >= 30,
        tier: 'platinum',
    },
    {
        id: 'perfect_day',
        emoji: '✨',
        title: 'Perfect Day',
        description: 'Achieve an optimal exposure score (40-100)',
        condition: (stats) => stats.perfectDays >= 1,
        tier: 'bronze',
    },
    {
        id: 'perfect_week',
        emoji: '🎯',
        title: 'Perfect Week',
        description: '7 perfect exposure days',
        condition: (stats) => stats.perfectDays >= 7,
        tier: 'gold',
    },
    {
        id: 'vitamin_d_champ',
        emoji: '💊',
        title: 'Vitamin D Champion',
        description: 'Maintain optimal Vit D status for a week',
        condition: (stats) => stats.vitDStatus === 'Optimal' || stats.vitDStatus === 'Good',
        tier: 'silver',
    },
    {
        id: 'hour_milestone',
        emoji: '⏰',
        title: 'Hour of Power',
        description: 'Total 60 minutes of sun exposure',
        condition: (stats) => stats.totalMinutes >= 60,
        tier: 'bronze',
    },
    {
        id: 'five_hours',
        emoji: '🌅',
        title: 'Golden Hours',
        description: 'Total 300 minutes of sun exposure',
        condition: (stats) => stats.totalMinutes >= 300,
        tier: 'silver',
    },
    {
        id: 'ten_hours',
        emoji: '🏖️',
        title: 'Sun Veteran',
        description: 'Total 600 minutes of sun exposure',
        condition: (stats) => stats.totalMinutes >= 600,
        tier: 'gold',
    },
];

// Tier colors for badge borders
export const TIER_COLORS = {
    bronze: '#CD7F32',
    silver: '#C0C0C0',
    gold: '#FFD700',
    platinum: '#E5E4E2',
};

/**
 * Evaluate which badges a user has earned
 * @param {object} stats - Stats from getSessionStats()
 * @returns {object} { earned: Badge[], locked: Badge[], progress: number }
 */
export const getAchievements = (stats) => {
    const earned = [];
    const locked = [];

    BADGE_DEFINITIONS.forEach(badge => {
        if (badge.condition(stats)) {
            earned.push({ ...badge, unlocked: true });
        } else {
            locked.push({ ...badge, unlocked: false });
        }
    });

    const progress = Math.round((earned.length / BADGE_DEFINITIONS.length) * 100);

    return { earned, locked, total: BADGE_DEFINITIONS.length, progress };
};

export default BADGE_DEFINITIONS;
