import React, { useState, useEffect } from 'react';
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    ActivityIndicator,
    Share,
    Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { FadeInDown, FadeInRight, ZoomIn } from 'react-native-reanimated';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { SPACING, TYPOGRAPHY, BORDER_RADIUS, SHADOWS, moderateScale } from '../constants/theme';
import { fetchSessions } from '../services/firestore';
import { calculateExposureScore } from '../utils/sunLogic';
import { getAchievements, TIER_COLORS } from '../utils/achievements';
import { getWeeklyChallenges, evaluateChallengeProgress, getWeekStart } from '../utils/weeklyChallenges';
import { Award, Target, Share2, Flame, ChevronRight, Trophy } from 'lucide-react-native';

export default function ActivityScreen() {
    const { colors, isDark } = useTheme();
    const { user, userProfile } = useAuth();
    const styles = React.useMemo(() => getStyles(colors, isDark), [colors, isDark]);

    const [loading, setLoading] = useState(true);
    const [achievements, setAchievements] = useState({ earned: [], locked: [], total: 0, progress: 0 });
    const [challenges, setChallenges] = useState([]);
    const [challengeProgress, setChallengeProgress] = useState([]);
    const [streak, setStreak] = useState(0);
    const [weekStats, setWeekStats] = useState({});
    const [todayScore, setTodayScore] = useState(0);
    const [totalSessions, setTotalSessions] = useState(0);

    useFocusEffect(
        React.useCallback(() => {
            if (user) {
                // Small delay to ensure Firestore writes from stopTimer have settled
                const timer = setTimeout(() => loadData(), 500);
                return () => clearTimeout(timer);
            }
        }, [user])
    );

    const loadData = async () => {
        try {
            setLoading(true);
            if (!user) { setLoading(false); return; }

            const logs = await fetchSessions(user.uid);
            if (!logs || logs.length === 0) { setLoading(false); return; }

            const now = new Date();
            const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
            const skinType = userProfile?.skinType || 3;

            // --- Streak ---
            let s = 0;
            let date = new Date(today);
            const hasToday = logs.some(l => new Date(l.date).toDateString() === date.toDateString());
            if (!hasToday) date.setDate(date.getDate() - 1);
            while (s < 365) {
                const dStr = date.toDateString();
                if (logs.some(l => new Date(l.date).toDateString() === dStr)) {
                    s++;
                    date.setDate(date.getDate() - 1);
                } else break;
            }
            setStreak(s);

            // --- Today's score ---
            const todaySessions = logs.filter(l => {
                const d = new Date(l.date);
                return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() === today.getTime();
            });
            let tScore = 0;
            todaySessions.forEach(l => {
                if (l.exposureScore !== undefined) {
                    tScore += l.exposureScore;
                } else {
                    const sd = calculateExposureScore(l.uvIndex || 0, l.exposureTime || l.duration || 0, l.skinType || skinType, l.isCloudy || false, l.spfLevel || (l.hasSunscreen ? 30 : 0));
                    tScore += sd.score;
                }
            });
            // Cap at 100 — completed sessions save 100
            setTodayScore(Math.min(Math.round(tScore), 100));
            setTotalSessions(logs.length);

            // --- Achievements ---
            const uniqueDays = new Set();
            let totalMins = 0;
            let perfectDays = 0;
            logs.forEach(l => {
                const d = new Date(l.date);
                const key = d.toDateString();
                uniqueDays.add(key);
                totalMins += (l.exposureTime || l.duration || 0);
            });

            // Count perfect days
            uniqueDays.forEach(dayStr => {
                const dayLogs = logs.filter(l => new Date(l.date).toDateString() === dayStr);
                let dayScore = 0;
                dayLogs.forEach(l => {
                    if (l.exposureScore !== undefined) dayScore += l.exposureScore;
                    else {
                        const sd = calculateExposureScore(l.uvIndex || 0, l.exposureTime || l.duration || 0, l.skinType || skinType, false, false);
                        dayScore += sd.score;
                    }
                });
                if (dayScore >= 40 && dayScore <= 100) perfectDays++;
            });

            const achStats = {
                totalSessions: logs.length,
                currentStreak: s,
                perfectDays,
                totalMinutes: totalMins,
                vitDStatus: userProfile?.vitDStatus || null,
            };
            setAchievements(getAchievements(achStats));

            // --- Weekly Challenges ---
            const weekStart = getWeekStart();
            const weekLogs = logs.filter(l => new Date(l.date) >= weekStart);
            const weekDays = new Set();
            let weekMins = 0;
            let optimalDays = 0;
            let excessDays = 0;

            weekLogs.forEach(l => {
                const d = new Date(l.date);
                weekDays.add(d.toDateString());
                weekMins += (l.exposureTime || l.duration || 0);
            });

            weekDays.forEach(dayStr => {
                const dayLogs = weekLogs.filter(l => new Date(l.date).toDateString() === dayStr);
                let dayScore = 0;
                dayLogs.forEach(l => {
                    if (l.exposureScore !== undefined) dayScore += l.exposureScore;
                    else {
                        const sd = calculateExposureScore(l.uvIndex || 0, l.exposureTime || l.duration || 0, skinType, false, false);
                        dayScore += sd.score;
                    }
                });
                if (dayScore >= 40 && dayScore <= 100) optimalDays++;
                if (dayScore > 100) excessDays++;
            });

            const wStats = {
                sessions: weekLogs.length,
                optimalDays,
                excessDays,
                totalMinutes: weekMins,
                currentStreak: s,
            };
            setWeekStats(wStats);

            const weeklyChallenges = getWeeklyChallenges();
            setChallenges(weeklyChallenges);
            setChallengeProgress(weeklyChallenges.map(c => evaluateChallengeProgress(c, wStats)));

        } catch (e) {
            console.error('Activity load error:', e);
        } finally {
            setLoading(false);
        }
    };

    const handleShare = async () => {
        try {
            const message = `☀️ My Suntime Activity\n\n` +
                `🔥 ${streak}-day streak\n` +
                `🏆 ${achievements.earned.length}/${achievements.total} badges earned\n` +
                `📊 Today's score: ${todayScore}%\n` +
                `📅 ${totalSessions} total sessions\n\n` +
                `Track your safe sun exposure with Suntime! 🌞`;

            await Share.share({
                message,
                title: 'My Suntime Activity',
            });
        } catch (e) {
            console.warn('Share error:', e);
        }
    };

    if (loading) {
        return (
            <SafeAreaView style={styles.container}>
                <ActivityIndicator size="large" color={colors.primary} />
            </SafeAreaView>
        );
    }

    return (
        <SafeAreaView style={styles.container}>
            <ScrollView
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}
            >
                {/* Header */}
                <Animated.View entering={FadeInDown} style={styles.header}>
                    <Text style={styles.title}>Activity</Text>
                    <Text style={styles.subtitle}>Your sun journey at a glance</Text>
                </Animated.View>

                {/* 1. Streak Banner */}
                <Animated.View entering={FadeInDown.delay(50)} style={styles.streakBanner}>
                    <View style={styles.streakLeft}>
                        <Flame size={22} color="#FF6D00" fill="#FF6D00" />
                        <Text style={styles.streakNumber}>{streak}</Text>
                        <Text style={styles.streakLabel}>day streak</Text>
                    </View>
                    <View style={styles.streakRight}>
                        <Text style={styles.streakEmoji}>
                            {streak >= 14 ? '🌟' : streak >= 7 ? '🔥' : streak >= 3 ? '💪' : '☀️'}
                        </Text>
                    </View>
                </Animated.View>

                {/* 2. Achievement Badges */}
                <Animated.View entering={FadeInDown.delay(100)} style={styles.card}>
                    <View style={styles.cardHeader}>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <Award size={18} color="#FFD700" style={{ marginRight: 8 }} />
                            <Text style={styles.cardTitle}>Achievements</Text>
                        </View>
                        <View style={[styles.badge, { backgroundColor: '#FF6D00' }]}>
                            <Text style={styles.badgeText}>{achievements.earned.length}/{achievements.total}</Text>
                        </View>
                    </View>

                    {/* Progress Bar */}
                    <View style={styles.progressBarBg}>
                        <View style={[styles.progressBarFill, { width: `${achievements.progress}%` }]} />
                    </View>

                    {/* Earned Badges */}
                    {achievements.earned.length > 0 && (
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                            {achievements.earned.map((b, i) => (
                                <Animated.View
                                    key={b.id}
                                    entering={ZoomIn.delay(i * 60)}
                                    style={styles.badgeItem}
                                >
                                    <View style={[styles.badgeCircle, { borderColor: TIER_COLORS[b.tier] }]}>
                                        <Text style={styles.badgeEmoji}>{b.emoji}</Text>
                                    </View>
                                    <Text style={styles.badgeLabel} numberOfLines={2}>{b.title}</Text>
                                </Animated.View>
                            ))}
                        </ScrollView>
                    )}

                    {/* Locked Preview */}
                    {achievements.locked.length > 0 && (
                        <View>
                            <Text style={styles.lockedTitle}>🔒 Next to unlock:</Text>
                            {achievements.locked.slice(0, 2).map(b => (
                                <View key={b.id} style={styles.lockedRow}>
                                    <Text style={styles.lockedEmoji}>🔒</Text>
                                    <View style={{ flex: 1 }}>
                                        <Text style={styles.lockedName}>{b.title}</Text>
                                        <Text style={styles.lockedDesc}>{b.description}</Text>
                                    </View>
                                </View>
                            ))}
                        </View>
                    )}

                    {achievements.earned.length === 0 && (
                        <Text style={styles.emptyText}>Start tracking sun sessions to earn badges! ☀️</Text>
                    )}
                </Animated.View>

                {/* 3. Weekly Challenges */}
                <Animated.View entering={FadeInDown.delay(150)} style={styles.card}>
                    <View style={styles.cardHeader}>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <Target size={18} color={colors.primary} style={{ marginRight: 8 }} />
                            <Text style={styles.cardTitle}>Weekly Challenges</Text>
                        </View>
                        <Text style={styles.weekLabel}>This Week</Text>
                    </View>

                    {challenges.map((ch, i) => {
                        const prog = challengeProgress[i] || { current: 0, target: ch.target, percent: 0, completed: false };
                        return (
                            <Animated.View
                                key={ch.id}
                                entering={FadeInRight.delay(i * 80)}
                                style={styles.challengeRow}
                            >
                                <View style={styles.challengeLeft}>
                                    <Text style={styles.challengeEmoji}>{ch.emoji}</Text>
                                    <View style={{ flex: 1 }}>
                                        <Text style={styles.challengeName}>{ch.title}</Text>
                                        <Text style={styles.challengeDesc}>{ch.description}</Text>
                                    </View>
                                </View>
                                <View style={styles.challengeRight}>
                                    {prog.completed ? (
                                        <View style={styles.completedBadge}>
                                            <Text style={styles.completedText}>✓</Text>
                                        </View>
                                    ) : (
                                        <Text style={styles.challengeProgressText}>
                                            {prog.current}/{prog.target}
                                        </Text>
                                    )}
                                </View>
                                {/* Progress bar */}
                                <View style={styles.challengeBarBg}>
                                    <View
                                        style={[
                                            styles.challengeBarFill,
                                            {
                                                width: `${prog.percent}%`,
                                                backgroundColor: prog.completed ? '#66BB6A' : colors.primary,
                                            },
                                        ]}
                                    />
                                </View>
                            </Animated.View>
                        );
                    })}
                </Animated.View>

                {/* 4. Share Your Story */}
                <Animated.View entering={FadeInDown.delay(200)} style={styles.card}>
                    <View style={styles.cardHeader}>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <Share2 size={18} color={colors.primary} style={{ marginRight: 8 }} />
                            <Text style={styles.cardTitle}>Share Your Story</Text>
                        </View>
                    </View>

                    {/* Preview Card */}
                    <View style={styles.storyPreview}>
                        <Text style={styles.storyTitle}>☀️ My Suntime Activity</Text>
                        <View style={styles.storyStatsRow}>
                            <View style={styles.storyStat}>
                                <Text style={styles.storyStatValue}>🔥 {streak}</Text>
                                <Text style={styles.storyStatLabel}>Streak</Text>
                            </View>
                            <View style={styles.storyStat}>
                                <Text style={styles.storyStatValue}>🏆 {achievements.earned.length}</Text>
                                <Text style={styles.storyStatLabel}>Badges</Text>
                            </View>
                            <View style={styles.storyStat}>
                                <Text style={styles.storyStatValue}>📊 {todayScore}%</Text>
                                <Text style={styles.storyStatLabel}>Today</Text>
                            </View>
                            <View style={styles.storyStat}>
                                <Text style={styles.storyStatValue}>📅 {totalSessions}</Text>
                                <Text style={styles.storyStatLabel}>Sessions</Text>
                            </View>
                        </View>
                    </View>

                    <TouchableOpacity style={styles.shareButton} onPress={handleShare} activeOpacity={0.8}>
                        <Share2 size={16} color="#FFFFFF" style={{ marginRight: 6 }} />
                        <Text style={styles.shareButtonText}>Share My Progress</Text>
                    </TouchableOpacity>
                </Animated.View>

            </ScrollView>
        </SafeAreaView>
    );
}

const getStyles = (colors, isDark) => StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.background,
    },
    scrollContent: {
        padding: SPACING.md,
        paddingBottom: 100,
    },
    header: {
        marginBottom: SPACING.md,
    },
    title: {
        ...TYPOGRAPHY.title,
        fontSize: moderateScale(24),
        color: colors.text,
        marginBottom: 2,
    },
    subtitle: {
        ...TYPOGRAPHY.body,
        color: colors.textSecondary,
        fontSize: moderateScale(13),
    },

    // Streak Banner
    streakBanner: {
        backgroundColor: isDark ? '#2A1A00' : '#FFF3E0',
        borderRadius: BORDER_RADIUS.lg,
        padding: 14,
        marginBottom: SPACING.md,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        borderWidth: 1,
        borderColor: isDark ? '#FF6D0033' : '#FFB74D44',
    },
    streakLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    streakNumber: {
        fontSize: 28,
        fontWeight: 'bold',
        color: '#FF6D00',
    },
    streakLabel: {
        fontSize: 14,
        fontWeight: '600',
        color: colors.textSecondary,
    },
    streakRight: {},
    streakEmoji: {
        fontSize: 28,
    },

    // Card
    card: {
        backgroundColor: colors.cardBackground,
        borderRadius: BORDER_RADIUS.lg,
        padding: SPACING.md,
        marginBottom: SPACING.md,
        ...SHADOWS.small,
        borderWidth: isDark ? 1 : 0,
        borderColor: isDark ? colors.border : 'transparent',
    },
    cardHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: SPACING.sm,
    },
    cardTitle: {
        fontSize: moderateScale(15),
        fontWeight: 'bold',
        color: colors.text,
    },
    badge: {
        paddingHorizontal: 10,
        paddingVertical: 3,
        borderRadius: 10,
    },
    badgeText: {
        color: '#FFF',
        fontSize: 11,
        fontWeight: 'bold',
    },

    // Progress Bar
    progressBarBg: {
        height: 5,
        backgroundColor: isDark ? '#333' : colors.border,
        borderRadius: 3,
        marginBottom: 12,
    },
    progressBarFill: {
        height: 5,
        backgroundColor: '#FFD700',
        borderRadius: 3,
    },

    // Badge Items
    badgeItem: {
        alignItems: 'center',
        marginRight: 12,
        width: 56,
    },
    badgeCircle: {
        width: 42,
        height: 42,
        borderRadius: 21,
        backgroundColor: isDark ? '#333' : '#FFF8E1',
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 2.5,
        marginBottom: 4,
        ...SHADOWS.small,
    },
    badgeEmoji: {
        fontSize: 18,
    },
    badgeLabel: {
        fontSize: 9,
        color: colors.text,
        textAlign: 'center',
        fontWeight: '600',
    },

    // Locked
    lockedTitle: {
        fontSize: 11,
        color: colors.textSecondary,
        marginBottom: 6,
        fontWeight: '600',
    },
    lockedRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 5,
        opacity: 0.5,
    },
    lockedEmoji: {
        fontSize: 16,
        marginRight: 8,
    },
    lockedName: {
        fontSize: 12,
        color: colors.text,
        fontWeight: '500',
    },
    lockedDesc: {
        fontSize: 10,
        color: colors.textSecondary,
    },
    emptyText: {
        fontSize: 12,
        color: colors.textSecondary,
        textAlign: 'center',
        paddingVertical: 10,
    },

    // Weekly Challenges
    weekLabel: {
        fontSize: 11,
        color: colors.textSecondary,
        fontWeight: '600',
    },
    challengeRow: {
        marginBottom: 12,
    },
    challengeLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 4,
    },
    challengeEmoji: {
        fontSize: 18,
        marginRight: 10,
    },
    challengeName: {
        fontSize: 13,
        fontWeight: '600',
        color: colors.text,
    },
    challengeDesc: {
        fontSize: 11,
        color: colors.textSecondary,
    },
    challengeRight: {
        position: 'absolute',
        right: 0,
        top: 4,
    },
    challengeProgressText: {
        fontSize: 12,
        fontWeight: 'bold',
        color: colors.primary,
    },
    completedBadge: {
        backgroundColor: '#66BB6A',
        width: 22,
        height: 22,
        borderRadius: 11,
        alignItems: 'center',
        justifyContent: 'center',
    },
    completedText: {
        color: '#FFF',
        fontSize: 12,
        fontWeight: 'bold',
    },
    challengeBarBg: {
        height: 4,
        backgroundColor: isDark ? '#333' : '#E0E0E0',
        borderRadius: 2,
        marginTop: 4,
    },
    challengeBarFill: {
        height: 4,
        borderRadius: 2,
    },

    // Social Story
    storyPreview: {
        backgroundColor: isDark ? '#1A1A1A' : '#FAFAFA',
        borderRadius: BORDER_RADIUS.md,
        padding: 12,
        marginBottom: SPACING.sm,
        borderWidth: 1,
        borderColor: isDark ? colors.border : '#E0E0E0',
    },
    storyTitle: {
        fontSize: 14,
        fontWeight: 'bold',
        color: colors.text,
        marginBottom: 10,
        textAlign: 'center',
    },
    storyStatsRow: {
        flexDirection: 'row',
        justifyContent: 'space-around',
    },
    storyStat: {
        alignItems: 'center',
    },
    storyStatValue: {
        fontSize: 14,
        fontWeight: 'bold',
        color: colors.text,
        marginBottom: 2,
    },
    storyStatLabel: {
        fontSize: 10,
        color: colors.textSecondary,
    },
    shareButton: {
        backgroundColor: colors.primary,
        borderRadius: BORDER_RADIUS.md,
        paddingVertical: 10,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        ...SHADOWS.small,
    },
    shareButtonText: {
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: 'bold',
    },
});
