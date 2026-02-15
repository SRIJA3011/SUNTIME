import React, { useState, useEffect } from 'react';
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    Platform,
    ActivityIndicator,
    Dimensions
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { FadeInDown, ZoomIn, FadeInRight } from 'react-native-reanimated';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useTheme } from '../context/ThemeContext';
import { SPACING, TYPOGRAPHY, BORDER_RADIUS, SHADOWS, moderateScale, GRADIENTS, GLASS } from '../constants/theme';
import { LinearGradient } from 'expo-linear-gradient';
import * as Location from 'expo-location';
import { fetchSessions } from '../services/firestore';
import { calculateExposureScore } from '../utils/sunLogic';
import { getSmartRecommendation } from '../utils/smartRecommendations';
import { getAchievements, TIER_COLORS } from '../utils/achievements';
import { estimateWeeklyVitD } from '../utils/vitaminDCalculator';
import { useAuth } from '../context/AuthContext';
import { ArrowLeft, Sun, Cloud, Info, TrendingUp, Calendar, AlertTriangle, CheckCircle, Activity, Award } from 'lucide-react-native';
import Svg, { Circle, G } from 'react-native-svg';
import { BarChart } from 'react-native-chart-kit';
import { interpolateColor, useSharedValue, useAnimatedProps, withTiming } from 'react-native-reanimated';

const SCREEN_WIDTH = Dimensions.get('window').width;

export default function ProgressScreen() {
    const navigation = useNavigation();
    const { user, userProfile } = useAuth();
    const { colors, isDark } = useTheme();
    const styles = React.useMemo(() => getStyles(colors), [colors]);

    const [todayMinutes, setTodayMinutes] = useState(0);
    const [exposureScore, setExposureScore] = useState(0);
    const [weeklyStreak, setWeeklyStreak] = useState(0);
    const [monthlyTotal, setMonthlyTotal] = useState(0);
    const [totalSessions, setTotalSessions] = useState(0);
    const [averagePerDay, setAveragePerDay] = useState(0);
    const [loading, setLoading] = useState(true);
    const [currentUV, setCurrentUV] = useState(0);
    const [weeklyData, setWeeklyData] = useState([]);
    const [achievements, setAchievements] = useState({ earned: [], locked: [], total: 0, progress: 0 });
    const [monthlyScores, setMonthlyScores] = useState({});
    const [weeklyVitD, setWeeklyVitD] = useState(null);
    const [trendData, setTrendData] = useState(null);
    const [bestSunTime, setBestSunTime] = useState(null);

    useEffect(() => {
        if (user) {
            loadProgress();
            fetchCurrentUV();
        }
    }, [user, userProfile]);

    const fetchCurrentUV = async () => {
        try {
            let { status } = await Location.requestForegroundPermissionsAsync();
            if (status !== 'granted') return;

            const location = await Location.getCurrentPositionAsync({});
            const { latitude, longitude } = location.coords;

            const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=uv_index&timezone=auto`;
            const response = await fetch(url);
            const data = await response.json();

            if (data.current) {
                setCurrentUV(data.current.uv_index);
            }
        } catch (error) {
            console.warn('Error fetching UV for progress:', error);
            // Fallback to 0 if fails
        }
    };

    useFocusEffect(
        React.useCallback(() => {
            if (user) loadProgress();
        }, [user, userProfile])
    );

    const loadProgress = async () => {
        try {
            setLoading(true);
            if (!user) {
                setLoading(false);
                return;
            }
            const logs = await fetchSessions(user.uid);

            if (!logs || logs.length === 0) {
                setLoading(false);
                return;
            }

            const now = new Date();
            const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

            // Calculate today's minutes and Exposure Score
            let todayMins = 0;
            let totalScore = 0;

            const todaySessions = logs.filter(log => {
                const logDate = new Date(log.date);
                const logDay = new Date(logDate.getFullYear(), logDate.getMonth(), logDate.getDate());
                return logDay.getTime() === today.getTime();
            });

            // User Skin Type (Fallback to 3)
            const currentSkinType = userProfile?.skinType || 3;

            todaySessions.forEach(log => {
                const duration = log.exposureTime || log.duration || 0;
                todayMins += duration;

                // Use saved completion score if available, otherwise estimate
                if (log.exposureScore !== undefined) {
                    totalScore += log.exposureScore;
                } else {
                    // Consistent calculation for legacy logs
                    // Defaulting to conservative assumptions if data missing
                    const uv = log.uvIndex || 0;
                    const durationMap = log.exposureTime || log.duration || 0;
                    const skin = log.skinType || currentSkinType; // Use log's skin type or current user's
                    const scoreData = calculateExposureScore(
                        uv,
                        durationMap,
                        skin,
                        false, // Assume no clouds if unknown
                        false  // Assume no sunscreen if unknown
                    );
                    totalScore += scoreData.score;
                }
            });

            setTodayMinutes(todayMins);
            setExposureScore(Math.round(totalScore));

            // Calculate weekly streak (consecutive days with sessions)
            let streak = 0;
            let checkDate = new Date(today);
            for (let i = 0; i < 7; i++) {
                const dayLogs = logs.filter(log => {
                    const logDate = new Date(log.date);
                    const logDay = new Date(logDate.getFullYear(), logDate.getMonth(), logDate.getDate());
                    return logDay.getTime() === checkDate.getTime();
                });
                if (dayLogs.length > 0) {
                    streak++;
                } else if (i > 0) { // Allow today to be empty if streak continues from yesterday
                    // Wait, standard streak logic: if today empty, streak is yesterday's streak?
                    // If I haven't done it TODAY, is my streak 5 or 0? 
                    // Usually 5 until day ends. 
                    // But here we check past 7 days.
                    // Simple logic: consecutive days going back from Yesterday (if today empty) or Today (if today not empty).
                    break;
                }
                checkDate.setDate(checkDate.getDate() - 1);
            }
            // Better streak logic exists in firestore.js getSessionStats, let's trust that logic?
            // Actually, I'll stick to the loop but allow today to be skipped.
            // Re-impl simple loop:
            let s = 0;
            let date = new Date(today);
            // Check today
            const hasToday = logs.some(l => new Date(l.date).toDateString() === date.toDateString());
            if (!hasToday) {
                date.setDate(date.getDate() - 1); // Start checking from yesterday
            }

            while (s < 365) {
                const dString = date.toDateString();
                const hasSession = logs.some(l => new Date(l.date).toDateString() === dString);
                if (hasSession) {
                    s++;
                    date.setDate(date.getDate() - 1);
                } else {
                    break;
                }
            }
            setWeeklyStreak(s);


            // Calculate monthly total
            const firstDayOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
            const monthSessions = logs.filter(log => {
                const logDate = new Date(log.date);
                return logDate >= firstDayOfMonth;
            });
            const monthMins = monthSessions.reduce((sum, log) => sum + (log.exposureTime || log.duration || 0), 0);
            setMonthlyTotal(monthMins);

            // Calculate average per day (total minutes / number of days with sessions)
            const uniqueDays = new Set();
            logs.forEach(log => {
                const logDate = new Date(log.date);
                const dayKey = `${logDate.getFullYear()}-${logDate.getMonth()}-${logDate.getDate()}`;
                uniqueDays.add(dayKey);
            });
            const totalMinutes = logs.reduce((sum, log) => sum + (log.exposureTime || log.duration || 0), 0);
            const avgPerDay = uniqueDays.size > 0 ? Math.round(totalMinutes / uniqueDays.size) : 0;
            setAveragePerDay(avgPerDay);

            // Total sessions
            setTotalSessions(logs.length);

            // --- 7-DAY CHART DATA ---
            const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
            const chartData = [];
            for (let i = 6; i >= 0; i--) {
                const d = new Date(today);
                d.setDate(d.getDate() - i);
                const dString = d.toDateString();
                const dayLogs = logs.filter(l => new Date(l.date).toDateString() === dString);
                let dayScore = 0;
                let dayMins = 0;
                dayLogs.forEach(l => {
                    dayMins += (l.exposureTime || l.duration || 0);
                    if (l.exposureScore !== undefined) {
                        dayScore += l.exposureScore;
                    } else {
                        const sd = calculateExposureScore(l.uvIndex || 0, l.exposureTime || l.duration || 0, l.skinType || currentSkinType, false, false);
                        dayScore += sd.score;
                    }
                });
                chartData.push({
                    day: dayNames[d.getDay()],
                    score: Math.min(Math.round(dayScore), 150),
                    minutes: dayMins,
                });
            }
            setWeeklyData(chartData);

            // --- ACHIEVEMENTS ---
            const achievementStats = {
                totalSessions: logs.length,
                totalMinutes: logs.reduce((sum, l) => sum + (l.exposureTime || l.duration || 0), 0),
                currentStreak: s,
                perfectDays: (() => {
                    const dScores = {};
                    logs.forEach(l => {
                        const dk = new Date(l.date).toDateString();
                        if (!dScores[dk]) dScores[dk] = 0;
                        dScores[dk] += (l.exposureScore || 0);
                    });
                    return Object.values(dScores).filter(v => v >= 40 && v <= 100).length;
                })(),
                vitDStatus: (() => {
                    const last7 = [];
                    for (let i = 0; i < 7; i++) {
                        const d = new Date(today);
                        d.setDate(d.getDate() - i);
                        const dk = d.toDateString();
                        const dayLogs2 = logs.filter(l => new Date(l.date).toDateString() === dk);
                        const ds = dayLogs2.reduce((sum, l) => sum + (l.exposureScore || 0), 0);
                        last7.push(ds);
                    }
                    const avg = last7.reduce((a, b) => a + b, 0) / 7;
                    if (avg >= 80) return 'Optimal';
                    if (avg >= 40) return 'Good';
                    if (avg > 10) return 'Fair';
                    return 'Low';
                })(),
            };
            setAchievements(getAchievements(achievementStats));

            // --- MONTHLY HEATMAP ---
            const monthScores = {};
            const currentMonth = today.getMonth();
            const currentYear = today.getFullYear();
            const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
            for (let d = 1; d <= daysInMonth; d++) {
                const dateObj = new Date(currentYear, currentMonth, d);
                const dk = dateObj.toDateString();
                const dLogs = logs.filter(l => new Date(l.date).toDateString() === dk);
                if (dLogs.length > 0) {
                    const dScore = dLogs.reduce((sum, l) => sum + (l.exposureScore || 0), 0);
                    monthScores[d] = dScore;
                }
            }
            setMonthlyScores(monthScores);

            // --- WEEKLY VITAMIN D ESTIMATE ---
            const weeklyVitDData = chartData.map(d => ({
                ...d,
                uvIndex: (() => {
                    // Find avg UV for sessions on that day
                    const dayIdx = 6 - chartData.indexOf(d);
                    const dd = new Date(today);
                    dd.setDate(dd.getDate() - dayIdx);
                    const dLogs = logs.filter(l => new Date(l.date).toDateString() === dd.toDateString());
                    if (dLogs.length === 0) return 3;
                    return dLogs.reduce((sum, l) => sum + (l.uvIndex || 3), 0) / dLogs.length;
                })(),
            }));
            setWeeklyVitD(estimateWeeklyVitD(weeklyVitDData, currentSkinType));

            // --- EXPOSURE TREND (this week vs last week) ---
            const thisWeekScore = chartData.reduce((s, d) => s + d.score, 0);
            let lastWeekScore = 0;
            for (let i = 13; i >= 7; i--) {
                const dd = new Date(today);
                dd.setDate(dd.getDate() - i);
                const dLogs = logs.filter(l => new Date(l.date).toDateString() === dd.toDateString());
                dLogs.forEach(l => { lastWeekScore += (l.exposureScore || 0); });
            }
            const trendPct = lastWeekScore > 0
                ? Math.round(((thisWeekScore - lastWeekScore) / lastWeekScore) * 100)
                : (thisWeekScore > 0 ? 100 : 0);
            setTrendData({
                thisWeek: Math.round(thisWeekScore),
                lastWeek: Math.round(lastWeekScore),
                change: trendPct,
                direction: trendPct > 0 ? 'up' : trendPct < 0 ? 'down' : 'same',
            });

            // --- BEST SUN TIME ---
            try {
                const { status } = await Location.getForegroundPermissionsAsync();
                if (status === 'granted') {
                    const loc = await Location.getLastKnownPositionAsync();
                    if (loc) {
                        const uvUrl = `https://api.open-meteo.com/v1/forecast?latitude=${loc.coords.latitude}&longitude=${loc.coords.longitude}&hourly=uv_index&timezone=auto&forecast_days=1`;
                        const uvResp = await fetch(uvUrl);
                        const uvData = await uvResp.json();
                        if (uvData.hourly?.uv_index && uvData.hourly?.time) {
                            const hours = uvData.hourly.time.map((t, i) => ({
                                hour: new Date(t).getHours(),
                                uv: uvData.hourly.uv_index[i],
                            }));
                            // Find 3-10 UV sweet spot for Vitamin D (not too high, not zero)
                            const goodHours = hours.filter(h => h.uv >= 2 && h.uv <= 6 && h.hour >= 7 && h.hour <= 17);
                            if (goodHours.length > 0) {
                                const best = goodHours.reduce((a, b) => {
                                    const aDist = Math.abs(a.uv - 4);
                                    const bDist = Math.abs(b.uv - 4);
                                    return aDist < bDist ? a : b;
                                });
                                const fmtHour = best.hour > 12 ? `${best.hour - 12}:00 PM` : best.hour === 12 ? '12:00 PM' : `${best.hour}:00 AM`;
                                setBestSunTime({ hour: fmtHour, uv: best.uv.toFixed(1) });
                            } else {
                                const peakHour = hours.reduce((a, b) => a.uv > b.uv ? a : b);
                                if (peakHour.uv > 0) {
                                    const fmtH = peakHour.hour > 12 ? `${peakHour.hour - 12}:00 PM` : `${peakHour.hour}:00 AM`;
                                    setBestSunTime({ hour: fmtH, uv: peakHour.uv.toFixed(1), caution: peakHour.uv > 6 });
                                }
                            }
                        }
                    }
                }
            } catch (e) {
                console.warn('Best sun time lookup skipped:', e.message);
            }

        } catch (error) {
            console.error('Error loading progress:', error);
        } finally {
            setLoading(false);
        }
    };

    const recommendedDaily = 30;

    // Score Helpers
    const getScoreInfo = (score) => {
        if (score < 40) return { label: 'Low', color: '#42A5F5', advice: 'Try to get more safe sun exposure.' };
        if (score <= 80) return { label: 'Optimal', color: '#66BB6A', advice: 'Perfect! Maintain this level.' };
        if (score <= 100) return { label: 'High', color: '#FFA726', advice: 'Caution: Approaching daily limit.' };
        return { label: 'Excessive', color: '#EF5350', advice: 'STOP. Daily safe limit exceeded.' };
    };

    const scoreInfo = getScoreInfo(exposureScore);

    const getRingColor = (score) => {
        if (score < 40) return '#42A5F5'; // Blue
        if (score <= 80) return '#66BB6A'; // Green
        if (score <= 100) return '#FFA726'; // Orange
        return '#EF5350'; // Red
    };

    const ringColor = getRingColor(exposureScore);
    const radius = 60;
    const circumference = 2 * Math.PI * radius;
    const strokeDashoffset = circumference - ((Math.min(exposureScore, 100) / 100) * circumference);

    return (
        <SafeAreaView style={styles.container}>
            <LinearGradient
                colors={isDark ? GRADIENTS.night : GRADIENTS.sunrise}
                style={StyleSheet.absoluteFillObject}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                opacity={isDark ? 0.8 : 0.3}
            />
            <ScrollView
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}
            >
                {/* Header */}
                <Animated.View entering={FadeInDown} style={styles.header}>
                    <Text style={styles.title}>Your Progress</Text>
                    <Text style={styles.subtitle}>Track your safe sun exposure journey</Text>
                </Animated.View>

                {/* EXPOSURE SCORE CARD (Main Feature) */}
                <Animated.View entering={ZoomIn} style={styles.card}>
                    <View style={styles.cardHeader}>
                        <Text style={styles.cardTitle}>Today's Exposure Score</Text>
                        <View style={[styles.badge, { backgroundColor: ringColor }]}>
                            <Text style={styles.badgeText}>{scoreInfo.label}</Text>
                        </View>
                    </View>

                    {/* Ring & Icon Row */}
                    <View style={styles.ringContainer}>
                        <View style={styles.ringWrapper}>
                            {/* SVG Ring */}
                            <Svg width="140" height="140" viewBox="0 0 140 140" style={{ transform: [{ rotate: '-90deg' }] }}>
                                {/* Background Circle */}
                                <Circle
                                    cx="70"
                                    cy="70"
                                    r={radius}
                                    stroke={isDark ? "#333" : "#E0E0E0"}
                                    strokeWidth="10"
                                    fill="transparent"
                                />
                                {/* Progress Circle */}
                                <Circle
                                    cx="70"
                                    cy="70"
                                    r={radius}
                                    stroke={ringColor}
                                    strokeWidth="10"
                                    fill="transparent"
                                    strokeDasharray={circumference}
                                    strokeDashoffset={strokeDashoffset}
                                    strokeLinecap="round"
                                />
                            </Svg>
                            <View style={styles.ringInner}>
                                <Text style={[styles.ringNumber, { color: ringColor }]}>{exposureScore}</Text>
                                <Text style={styles.ringTotal}>/ 100</Text>
                            </View>
                        </View>

                        {/* Decoration Icon */}
                        <View style={styles.weatherIcon}>
                            {/* Static visual matching screenshot style */}
                            <Sun size={48} color="#FFB74D" style={{ position: 'absolute', top: -10, right: -10 }} />
                            <Cloud size={32} color={isDark ? '#FFF' : '#CFD8DC'} style={{ position: 'absolute', bottom: 0, left: -5 }} />
                        </View>
                    </View>

                    {/* Gradient Bar */}
                    <View style={styles.barContainer}>
                        <View style={styles.gradientBarWrapper}>
                            <LinearGradient
                                colors={['#42A5F5', '#66BB6A', '#FFA726', '#EF5350']}
                                start={{ x: 0, y: 0 }}
                                end={{ x: 1, y: 0 }}
                                style={styles.gradientBar}
                            />
                            {/* Thumb Indicator */}
                            <Animated.View
                                style={[
                                    styles.thumb,
                                    {
                                        left: `${Math.min(Math.max((exposureScore / 100) * 100, 0), 100)}%`
                                    }
                                ]}
                            />
                        </View>
                        <View style={styles.barLabels}>
                            <Text style={styles.barLabelText}>Low</Text>
                            <Text style={[styles.barLabelText, { textAlign: 'center' }]}>Optimal</Text>
                            <Text style={[styles.barLabelText, { textAlign: 'right' }]}>High</Text>
                        </View>
                    </View>

                    {/* Footer Info */}
                    <View style={styles.exposureFooter}>
                        <Sun size={16} color={colors.textSecondary} style={{ marginRight: 6 }} />
                        <Text style={styles.footerText}>{todayMinutes} minutes of exposure today</Text>
                    </View>
                </Animated.View>

                {/* 7-DAY EXPOSURE CHART */}
                {weeklyData.length > 0 && (
                    <Animated.View entering={FadeInDown.delay(50)} style={styles.card}>
                        <View style={styles.cardHeader}>
                            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                <Activity size={20} color={colors.primary} style={{ marginRight: 8 }} />
                                <Text style={styles.cardTitle}>7-Day Exposure</Text>
                            </View>
                        </View>
                        <BarChart
                            data={{
                                labels: weeklyData.map(d => d.day),
                                datasets: [{ data: weeklyData.map(d => d.score) }],
                            }}
                            width={SCREEN_WIDTH - 80}
                            height={180}
                            fromZero
                            showBarTops={false}
                            withInnerLines={false}
                            segments={4}
                            chartConfig={{
                                backgroundColor: 'transparent',
                                backgroundGradientFrom: colors.cardBackground,
                                backgroundGradientTo: colors.cardBackground,
                                decimalPlaces: 0,
                                color: (opacity = 1) => `rgba(255, 109, 0, ${opacity})`,
                                labelColor: () => colors.textSecondary,
                                barPercentage: 0.6,
                                propsForBackgroundLines: {
                                    strokeDasharray: '',
                                    stroke: colors.border,
                                    strokeWidth: 0.5,
                                },
                            }}
                            style={{ borderRadius: 12, marginLeft: -16 }}
                        />
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 }}>
                            <Text style={{ fontSize: 11, color: colors.textSecondary }}>Score per day (0-100 optimal)</Text>
                            <Text style={{ fontSize: 11, color: '#FF6D00', fontWeight: 'bold' }}>
                                Avg: {Math.round(weeklyData.reduce((s, d) => s + d.score, 0) / 7)}
                            </Text>
                        </View>
                    </Animated.View>
                )}

                {/* SMART RECOMMENDATION CARD */}
                {(() => {
                    const rec = getSmartRecommendation(currentUV, userProfile?.skinType || 3, 'Sunny', 28);

                    return (
                        <Animated.View entering={FadeInDown.delay(100)} style={styles.recommendationCard}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                                <Info size={20} color={rec.color || "#FFA726"} style={{ marginRight: 8 }} />
                                <Text style={styles.recTitle}>Smart Recommendation (UV: {currentUV})</Text>
                            </View>
                            <Text style={styles.recText}>
                                {rec.text}
                            </Text>

                            {/* Accessories Row */}
                            <View style={{ flexDirection: 'row', marginTop: 12, gap: 12, flexWrap: 'wrap' }}>
                                {rec.accessories.map((acc, index) => (
                                    <View key={index} style={{ alignItems: 'center', width: 60 }}>
                                        <View style={{
                                            width: 40, height: 40, borderRadius: 20,
                                            backgroundColor: '#FFF', alignItems: 'center', justifyContent: 'center',
                                            marginBottom: 4,
                                            ...SHADOWS.small
                                        }}>
                                            <Text style={{ fontSize: 20 }}>
                                                {/* Robust Emoji Mapping */}
                                                {acc.includes('Glasses') || acc.includes('Sunglasses') ? '🕶️' :
                                                    acc.includes('Hat') ? '🧢' :
                                                        acc.includes('Shirt') || acc.includes('Sleeves') || acc.includes('Cover') ? '👕' :
                                                            acc.includes('Umbrella') || acc.includes('Shade') ? '☂️' :
                                                                acc.includes('Sunscreen') || acc.includes('SPF') ? '🧴' :
                                                                    acc.includes('Enjoy') ? '😎' :
                                                                        acc.includes('Avoid') ? '🏠' : '✅'}
                                            </Text>
                                        </View>
                                        <Text style={{ fontSize: 10, color: '#5D4037', textAlign: 'center' }}>{acc}</Text>
                                    </View>
                                ))}
                            </View>

                        </Animated.View>
                    );
                })()}

                {/* Stats Grid - Streak & Monthly */}
                <View style={styles.statsGrid}>
                    <Animated.View entering={FadeInRight} style={styles.miniStatCard}>
                        <Text style={styles.miniStatNumber}>{weeklyStreak}</Text>
                        <Text style={styles.miniStatLabel}>Day Streak</Text>
                    </Animated.View>

                    <Animated.View entering={FadeInRight.delay(50)} style={styles.miniStatCard}>
                        <Text style={styles.miniStatNumber}>{monthlyTotal}</Text>
                        <Text style={styles.miniStatLabel}>Monthly Minutes</Text>
                    </Animated.View>
                </View>

                {/* Trend Banner */}
                {trendData && (
                    <Animated.View entering={FadeInDown.delay(100)} style={{
                        backgroundColor: colors.cardBackground,
                        borderRadius: BORDER_RADIUS.lg,
                        padding: 14,
                        marginBottom: SPACING.lg,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        ...SHADOWS.small,
                    }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <Text style={{ fontSize: 22, marginRight: 10 }}>
                                {trendData.direction === 'up' ? '📈' : trendData.direction === 'down' ? '📉' : '➡️'}
                            </Text>
                            <View>
                                <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>Weekly Trend</Text>
                                <Text style={{ fontSize: 11, color: colors.textSecondary }}>vs last week</Text>
                            </View>
                        </View>
                        <Text style={{
                            fontSize: 24, fontWeight: 'bold',
                            color: trendData.change > 0 ? '#66BB6A' : trendData.change < 0 ? '#EF5350' : '#FFA726',
                        }}>
                            {trendData.change > 0 ? '+' : ''}{trendData.change}%
                        </Text>
                    </Animated.View>
                )}

                {/* ACHIEVEMENT BADGES */}
                <Animated.View entering={FadeInDown.delay(150)} style={styles.card}>
                    <View style={styles.cardHeader}>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <Award size={20} color="#FFD700" style={{ marginRight: 8 }} />
                            <Text style={styles.cardTitle}>Achievements</Text>
                        </View>
                        <View style={[styles.badge, { backgroundColor: '#FF6D00' }]}>
                            <Text style={styles.badgeText}>{achievements.earned.length}/{achievements.total}</Text>
                        </View>
                    </View>

                    {/* Progress Bar */}
                    <View style={{ height: 6, backgroundColor: colors.border, borderRadius: 3, marginBottom: 16 }}>
                        <View style={{
                            height: 6,
                            backgroundColor: '#FFD700',
                            borderRadius: 3,
                            width: `${achievements.progress}%`,
                        }} />
                    </View>

                    {/* Earned Badges */}
                    {achievements.earned.length > 0 && (
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                            {achievements.earned.map((badge, i) => (
                                <Animated.View
                                    key={badge.id}
                                    entering={ZoomIn.delay(i * 80)}
                                    style={{
                                        alignItems: 'center',
                                        marginRight: 16,
                                        width: 72,
                                    }}
                                >
                                    <View style={{
                                        width: 52,
                                        height: 52,
                                        borderRadius: 26,
                                        backgroundColor: isDark ? '#333' : '#FFF8E1',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        borderWidth: 2.5,
                                        borderColor: TIER_COLORS[badge.tier],
                                        marginBottom: 6,
                                        ...SHADOWS.small,
                                    }}>
                                        <Text style={{ fontSize: 24 }}>{badge.emoji}</Text>
                                    </View>
                                    <Text style={{ fontSize: 10, color: colors.text, textAlign: 'center', fontWeight: '600' }} numberOfLines={2}>
                                        {badge.title}
                                    </Text>
                                </Animated.View>
                            ))}
                        </ScrollView>
                    )}

                    {/* Locked Badges Preview */}
                    {achievements.locked.length > 0 && (
                        <View>
                            <Text style={{ fontSize: 12, color: colors.textSecondary, marginBottom: 8, fontWeight: '600' }}>
                                🔒 Next to unlock:
                            </Text>
                            {achievements.locked.slice(0, 2).map((badge) => (
                                <View key={badge.id} style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    paddingVertical: 6,
                                    opacity: 0.5,
                                }}>
                                    <Text style={{ fontSize: 20, marginRight: 10 }}>🔒</Text>
                                    <View>
                                        <Text style={{ fontSize: 13, color: colors.text, fontWeight: '500' }}>{badge.title}</Text>
                                        <Text style={{ fontSize: 11, color: colors.textSecondary }}>{badge.description}</Text>
                                    </View>
                                </View>
                            ))}
                        </View>
                    )}

                    {achievements.earned.length === 0 && (
                        <Text style={{ fontSize: 13, color: colors.textSecondary, textAlign: 'center', paddingVertical: 12 }}>
                            Start tracking sun sessions to earn badges! ☀️
                        </Text>
                    )}
                </Animated.View>

                {/* MONTHLY HEATMAP CALENDAR */}
                <Animated.View entering={FadeInDown.delay(200)} style={styles.card}>
                    <View style={styles.cardHeader}>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <Calendar size={20} color={colors.primary} style={{ marginRight: 8 }} />
                            <Text style={styles.cardTitle}>Monthly Heatmap</Text>
                        </View>
                        <Text style={{ fontSize: 12, color: colors.textSecondary }}>
                            {new Date().toLocaleString('default', { month: 'long', year: 'numeric' })}
                        </Text>
                    </View>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
                        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
                            <Text key={i} style={{ flex: 1, textAlign: 'center', fontSize: 10, fontWeight: '600', color: colors.textSecondary }}>{d}</Text>
                        ))}
                    </View>
                    {(() => {
                        const now = new Date();
                        const year = now.getFullYear();
                        const month = now.getMonth();
                        const daysInMonth = new Date(year, month + 1, 0).getDate();
                        const firstDayOfWeek = new Date(year, month, 1).getDay();
                        const weeks = [];
                        let day = 1;
                        for (let w = 0; w < 6 && day <= daysInMonth; w++) {
                            const cells = [];
                            for (let d = 0; d < 7; d++) {
                                if ((w === 0 && d < firstDayOfWeek) || day > daysInMonth) {
                                    cells.push(<View key={`${w}-${d}`} style={{ flex: 1, aspectRatio: 1, margin: 2 }} />);
                                } else {
                                    const score = monthlyScores[day];
                                    const isToday = day === now.getDate();
                                    let dotColor = isDark ? '#333' : '#E0E0E0'; // No data
                                    if (score !== undefined) {
                                        if (score > 100) dotColor = '#EF5350'; // Excessive
                                        else if (score >= 40) dotColor = '#66BB6A'; // Optimal
                                        else if (score > 0) dotColor = '#FFB74D'; // Low
                                    }
                                    cells.push(
                                        <View key={`${w}-${d}`} style={{ flex: 1, aspectRatio: 1, margin: 2, alignItems: 'center', justifyContent: 'center' }}>
                                            <View style={{
                                                width: '85%', height: '85%', borderRadius: 8,
                                                backgroundColor: dotColor,
                                                alignItems: 'center', justifyContent: 'center',
                                                borderWidth: isToday ? 2 : 0,
                                                borderColor: isToday ? '#FF6D00' : 'transparent',
                                            }}>
                                                <Text style={{ fontSize: 10, fontWeight: '600', color: score !== undefined ? '#FFF' : colors.textSecondary }}>{day}</Text>
                                            </View>
                                        </View>
                                    );
                                    day++;
                                }
                            }
                            weeks.push(<View key={w} style={{ flexDirection: 'row' }}>{cells}</View>);
                        }
                        return weeks;
                    })()}
                    <View style={{ flexDirection: 'row', justifyContent: 'center', marginTop: 10, gap: 16 }}>
                        {[{ label: 'Optimal', color: '#66BB6A' }, { label: 'Low', color: '#FFB74D' }, { label: 'Excess', color: '#EF5350' }, { label: 'None', color: isDark ? '#333' : '#E0E0E0' }].map(l => (
                            <View key={l.label} style={{ flexDirection: 'row', alignItems: 'center' }}>
                                <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: l.color, marginRight: 4 }} />
                                <Text style={{ fontSize: 10, color: colors.textSecondary }}>{l.label}</Text>
                            </View>
                        ))}
                    </View>
                </Animated.View>

                {/* WEEKLY VITAMIN D ESTIMATE & BEST SUN TIME */}
                <View style={styles.statsGrid}>
                    {weeklyVitD && (
                        <Animated.View entering={FadeInRight.delay(50)} style={styles.miniStatCard}>
                            <Text style={{ fontSize: 24, marginBottom: 4 }}>💊</Text>
                            <Text style={[styles.miniStatNumber, { fontSize: 22 }]}>
                                {weeklyVitD.weeklyIU.toLocaleString()}
                            </Text>
                            <Text style={styles.miniStatLabel}>Est. Weekly IU</Text>
                            <View style={{ marginTop: 6, width: '100%', height: 4, backgroundColor: colors.border, borderRadius: 2 }}>
                                <View style={{ height: 4, backgroundColor: '#4CAF50', borderRadius: 2, width: `${weeklyVitD.percentOfGoal}%` }} />
                            </View>
                            <Text style={{ fontSize: 9, color: colors.textSecondary, marginTop: 3 }}>
                                {weeklyVitD.percentOfGoal}% of 7,000 IU goal
                            </Text>
                        </Animated.View>
                    )}
                    {bestSunTime && (
                        <Animated.View entering={FadeInRight.delay(100)} style={styles.miniStatCard}>
                            <Text style={{ fontSize: 24, marginBottom: 4 }}>🎯</Text>
                            <Text style={[styles.miniStatNumber, { fontSize: 16 }]}>
                                {bestSunTime.hour}
                            </Text>
                            <Text style={styles.miniStatLabel}>Best Time Today</Text>
                            <Text style={{ fontSize: 10, color: bestSunTime.caution ? '#EF5350' : '#66BB6A', marginTop: 4, fontWeight: '600' }}>
                                UV {bestSunTime.uv} {bestSunTime.caution ? '⚠️' : '✓'}
                            </Text>
                        </Animated.View>
                    )}
                </View>

                {/* All-Time Stats */}
                <View style={styles.card}>
                    <Text style={styles.cardTitle}>All-Time Statistics</Text>
                    <View style={styles.statRow}>
                        <Text style={styles.statRowLabel}>Total Sessions</Text>
                        <Text style={styles.statRowValue}>{totalSessions}</Text>
                    </View>
                    <View style={styles.statLine} />
                    <View style={styles.statRow}>
                        <Text style={styles.statRowLabel}>Average per Day</Text>
                        <Text style={styles.statRowValue}>{averagePerDay} min</Text>
                    </View>
                </View>

                {/* Legend Card */}
                <View style={styles.card}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: SPACING.md }}>
                        <TrendingUp size={20} color={colors.primary} style={{ marginRight: 8 }} />
                        <Text style={styles.cardTitle}>Understanding Your Score</Text>
                    </View>

                    <View style={styles.legendItem}>
                        <Text style={styles.legendText}>
                            <Text style={{ color: '#42A5F5', fontWeight: 'bold' }}>• 0-40: </Text>
                            Low exposure - consider more outdoor time
                        </Text>
                    </View>
                    <View style={styles.legendItem}>
                        <Text style={styles.legendText}>
                            <Text style={{ color: '#66BB6A', fontWeight: 'bold' }}>• 40-80: </Text>
                            Optimal - great for Vitamin D
                        </Text>
                    </View>
                    <View style={styles.legendItem}>
                        <Text style={styles.legendText}>
                            <Text style={{ color: '#FFA726', fontWeight: 'bold' }}>• 80-100: </Text>
                            High - approaching limit
                        </Text>
                    </View>
                    <View style={styles.legendItem}>
                        <Text style={styles.legendText}>
                            <Text style={{ color: '#EF5350', fontWeight: 'bold' }}>• 100+: </Text>
                            Excessive - limit exceeded
                        </Text>
                    </View>
                    <View style={{ marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border }}>
                        <Text style={{ fontSize: 12, color: colors.textSecondary, lineHeight: 18 }}>
                            Your Exposure Score tracks the daily UV dose relative to your skin type's safe limit.
                            {'\n'}
                            <Text style={{ fontWeight: 'bold' }}>100% Score = Maximum safe daily exposure reached.</Text>
                        </Text>
                    </View>
                </View>

                {/* Disclaimer */}
                <View style={styles.disclaimer}>
                    <Info size={16} color={colors.textSecondary} style={{ marginRight: 8, marginTop: 2 }} />
                    <Text style={styles.disclaimerText}>
                        This is an estimation for awareness only, not medical advice. Always consult healthcare professionals.
                    </Text>
                </View>

            </ScrollView >
        </SafeAreaView >
    );
}

const getStyles = (colors) => StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.background,
    },
    scrollContent: {
        padding: SPACING.lg,
        paddingBottom: 100,
    },
    header: {
        marginBottom: SPACING.lg,
    },
    title: {
        ...TYPOGRAPHY.title,
        fontSize: moderateScale(28),
        color: colors.text,
        marginBottom: 4,
    },
    subtitle: {
        ...TYPOGRAPHY.body,
        color: colors.textSecondary,
        fontSize: moderateScale(14),
    },
    // Cards
    card: {
        backgroundColor: colors.cardBackground,
        borderRadius: BORDER_RADIUS.xl,
        padding: SPACING.lg,
        marginBottom: SPACING.lg,
        ...SHADOWS.small,
    },
    cardHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: SPACING.lg,
    },
    cardTitle: {
        fontSize: moderateScale(16),
        fontWeight: 'bold',
        color: colors.text,
    },
    badge: {
        paddingHorizontal: 12,
        paddingVertical: 4,
        borderRadius: 12,
    },
    badgeText: {
        color: '#FFF',
        fontSize: 12,
        fontWeight: 'bold',
    },
    // Ring
    ringContainer: {
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: SPACING.xl,
        paddingHorizontal: SPACING.lg,
    },
    ringWrapper: {
        width: 140,
        height: 140,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: SPACING.xl, // Space between ring and sun icon
    },
    ringInner: {
        position: 'absolute',
        justifyContent: 'center',
        alignItems: 'center',
    },
    ringNumber: {
        fontSize: 40,
        fontWeight: 'bold',
        color: colors.text,
    },
    ringTotal: {
        fontSize: 14,
        color: colors.textSecondary,
        marginTop: -4,
    },
    weatherIcon: {
        width: 60,
        height: 60,
        // This is a placeholder for the Sun+Cloud composition
    },
    // Gradient Bar
    barContainer: {
        marginBottom: SPACING.lg,
    },
    gradientBarWrapper: {
        height: 8,
        borderRadius: 4,
        backgroundColor: colors.border,
        marginBottom: 8,
        justifyContent: 'center',
    },
    gradientBar: {
        flex: 1,
        borderRadius: 4,
    },
    thumb: {
        position: 'absolute',
        width: 14,
        height: 14,
        borderRadius: 7,
        backgroundColor: '#FFF',
        borderWidth: 2,
        borderColor: colors.text,
        marginLeft: -7, // center thumb
        ...SHADOWS.small
    },
    barLabels: {
        flexDirection: 'row',
        justifyContent: 'space-between',
    },
    barLabelText: {
        fontSize: 10,
        color: colors.textSecondary,
        width: 50,
    },
    exposureFooter: {
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: colors.background, // Slight contrast
        padding: SPACING.sm,
        borderRadius: BORDER_RADIUS.md,
    },
    footerText: {
        color: colors.textSecondary,
        fontSize: 13,
    },
    // Rec Card
    recommendationCard: {
        backgroundColor: '#EFEBE9', // Beige/Light Grey
        borderRadius: BORDER_RADIUS.lg,
        padding: SPACING.lg,
        marginBottom: SPACING.lg,
        borderLeftWidth: 4,
        borderLeftColor: '#8D6E63', // Brownish
    },
    recTitle: {
        fontSize: 16,
        fontWeight: 'bold',
        color: '#3E2723',
    },
    recText: {
        fontSize: 14,
        color: '#5D4037',
        lineHeight: 20,
    },
    // Stats Grid
    statsGrid: {
        flexDirection: 'row',
        gap: SPACING.md,
        marginBottom: SPACING.lg,
    },
    miniStatCard: {
        flex: 1,
        backgroundColor: colors.cardBackground, // USE THEME
        borderRadius: BORDER_RADIUS.lg,
        padding: SPACING.xl,
        alignItems: 'center',
        justifyContent: 'center',
        ...SHADOWS.small,
        minHeight: 120,
    },
    miniStatNumber: {
        fontSize: 48,
        fontWeight: 'bold',
        color: '#EF6C00', // Orange remains good
        marginBottom: 4,
    },
    miniStatLabel: {
        fontSize: 12,
        color: colors.textSecondary, // USE THEME
        textAlign: 'center',
    },
    // All time
    statRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: SPACING.sm,
    },
    statLine: {
        height: 1,
        backgroundColor: colors.border,
        marginVertical: SPACING.xs,
    },
    statRowLabel: {
        fontSize: 14,
        color: colors.textSecondary,
    },
    statRowValue: {
        fontSize: 14,
        fontWeight: 'bold',
        color: colors.text,
    },
    // Legend
    legendItem: {
        marginBottom: 8,
    },
    legendText: {
        fontSize: 13,
        color: colors.text,
        lineHeight: 18,
    },
    // Disclaimer
    disclaimer: {
        backgroundColor: colors.backgroundLight,
        padding: SPACING.md,
        borderRadius: BORDER_RADIUS.lg,
        flexDirection: 'row',
        alignItems: 'flex-start',
    },
    disclaimerText: {
        flex: 1,
        fontSize: 12,
        color: colors.textSecondary,
        lineHeight: 16,
    }
});
