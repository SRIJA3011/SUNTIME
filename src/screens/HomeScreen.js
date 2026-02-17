import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    ActivityIndicator,
    Alert,
    ScrollView,
    InteractionManager,
    BackHandler,
    ToastAndroid,
    Platform,
    AppState
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import * as Location from 'expo-location';
import * as Haptics from 'expo-haptics';
import {
    scheduleImmediateNotification,
    scheduleNotificationAtDate,
    scheduleDailyNotification,
    cancelNotification,
    getScheduledNotifications,
    requestNotificationPermissions
} from '../utils/notifications';
import Animated, {
    FadeInDown,
    ZoomIn,
    useSharedValue,
    withRepeat,
    withSequence,
    withSpring,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../context/ThemeContext';
import { SPACING, TYPOGRAPHY, BORDER_RADIUS, SHADOWS, moderateScale, GRADIENTS, COLORS } from '../constants/theme';

import { saveSessionToFirestore, checkDailySessionLimit, updateDailySession, fetchSessions } from '../services/firestore';
import { auth } from '../config/firebase';
import {
    getUserSettings,
    getManualUV,
    getDefaultPreferences,
    getActiveTimer,
    setActiveTimer,
    clearActiveTimer
} from '../utils/storage';
import { calculateSafeTime, getUVCategory, calculateExposureScore } from '../utils/sunLogic';
import { getVitDMinutesNeeded, getVitDRemaining } from '../utils/vitaminDCalculator';
import { getSmartRecommendation } from '../utils/smartRecommendations';

import AsyncStorage from '@react-native-async-storage/async-storage';
import StandardButton from '../components/common/StandardButton';
import SessionCompleteOverlay from '../components/SessionCompleteOverlay';
import WeatherCard from '../components/WeatherCard';

const APP_VERSION = '1.0.0';

const UV_SCALE_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const getScaleColor = (uv) => {
    if (uv <= 2) return '#2E7D32'; // Strong Green
    if (uv <= 5) return '#F9A825'; // Vibrant Gold
    if (uv <= 7) return '#EF6C00'; // Deep Orange
    if (uv <= 10) return '#C62828'; // Strong Red
    return '#6A1B9A'; // Deep Violet
};

const ACCESSORY_EMOJI = {
    'Sunscreen': '🧴',
    'Glasses': '🕶️',
    'Hat': '🧢',
    'Umbrella': '☂️',
    'Shirt': '👕',
    'Avoid': '🚫',
    'Enjoy': '😎',
};

const RISK_LEVELS = [
    { range: '0-2', level: 'Low', color: '#2E7D32' },
    { range: '3-5', level: 'Moderate', color: '#F9A825' },
    { range: '6-7', level: 'High', color: '#EF6C00' },
    { range: '8-10', level: 'Very High', color: '#C62828' },
    { range: '11+', level: 'Extreme', color: '#6A1B9A' },
];

export default function HomeScreen({ navigation }) {
    const { colors, isDark } = useTheme();
    // We override styles to enforce the "Original" look regardless of theme for now, 
    // or we adapt delicately. The user asked for "Restore... EXACTLY".
    // Reference screenshots are Light/Peach mode.
    // I will force specific colors in styles but use theme for structure if needed.
    const styles = useMemo(() => getStyles(colors, isDark), [colors, isDark]);

    // UV & Weather state
    const [uvIndex, setUvIndex] = useState(null);
    const [weatherData, setWeatherData] = useState(null);
    const [loading, setLoading] = useState(true);

    // Timer state
    const [skinType, setSkinType] = useState(3);
    const [isCloudy, setIsCloudy] = useState(false);
    const [spfLevel, setSpfLevel] = useState(0);

    // Sunscreen Reapply Timer (2 hours = 7200 seconds)
    const [reapplyTimeLeft, setReapplyTimeLeft] = useState(null);
    const [reapplyEndTimestamp, setReapplyEndTimestamp] = useState(null);
    const reapplyIntervalRef = useRef(null);
    const [safeMinutes, setSafeMinutes] = useState(30);
    const [isManualData, setIsManualData] = useState(false);

    // Modal state
    const [showWhatsNew, setShowWhatsNew] = useState(false);

    // Timer logic
    const [timeLeft, setTimeLeft] = useState(1800);
    const [isActive, setIsActive] = useState(false);
    const [hasStarted, setHasStarted] = useState(false);
    const [isSessionComplete, setIsSessionComplete] = useState(false);
    const [endTimestamp, setEndTimestamp] = useState(null);
    const intervalRef = useRef(null);
    const notificationIdRef = useRef(null);

    // Daily Limit State
    const [isDailyLimitReached, setIsDailyLimitReached] = useState(false);
    const [hourlyUV, setHourlyUV] = useState([]);
    const [vitDInfo, setVitDInfo] = useState(null);

    // Check Daily Limit based on Exposure Score
    useFocusEffect(
        useCallback(() => {
            const checkDailyScore = async () => {
                if (!auth.currentUser) return;
                try {
                    const logs = await fetchSessions(auth.currentUser.uid);
                    if (!logs) return;

                    const now = new Date();
                    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

                    const todaySessions = logs.filter(log => {
                        const logDate = new Date(log.date);
                        const logDay = new Date(logDate.getFullYear(), logDate.getMonth(), logDate.getDate());
                        return logDay.getTime() === today.getTime();
                    });

                    let totalScore = 0;
                    let todayMins = 0;

                    todaySessions.forEach(log => {
                        todayMins += (log.exposureTime || log.duration || 0);
                        if (log.exposureScore !== undefined) {
                            totalScore += log.exposureScore;
                        } else {
                            const scoreData = calculateExposureScore(
                                log.uvIndex || 0,
                                log.exposureTime || log.duration || 0,
                                log.skinType || skinType,
                                log.isCloudy || false,
                                log.spfLevel || (log.hasSunscreen ? 30 : 0)
                            );
                            totalScore += scoreData.score;
                        }
                    });

                    if (Math.round(totalScore) >= 100) {
                        setIsDailyLimitReached(true);
                    } else {
                        setIsDailyLimitReached(false);
                    }

                    // Vitamin D Optimizer
                    if (uvIndex != null) {
                        const vitDNeeded = getVitDMinutesNeeded(uvIndex, skinType);
                        const vitDRemain = getVitDRemaining(vitDNeeded.minutesNeeded, todayMins);
                        setVitDInfo({ ...vitDNeeded, ...vitDRemain });
                    }
                } catch (error) {
                    console.error("Error checking daily limit:", error);
                }
            };
            checkDailyScore();
        }, [skinType]) // Re-check if skinType changes, though usually static per session
    );

    // Animation values
    const pulseValue = useSharedValue(1);

    useEffect(() => {
        const task = InteractionManager.runAfterInteractions(() => {
            requestAnimationFrame(() => {
                try {
                    pulseValue.value = withRepeat(
                        withSequence(
                            withSpring(1.05, { damping: 2 }),
                            withSpring(1, { damping: 2 })
                        ),
                        -1,
                        true
                    );
                } catch (error) {
                    console.error('Animation error:', error);
                }
            });
        });
        return () => task.cancel();
    }, []);

    // Check for app updates
    useEffect(() => {
        const checkVersion = async () => {
            try {
                const lastVersion = await AsyncStorage.getItem('last_seen_version');
                if (lastVersion !== APP_VERSION) {
                    setShowWhatsNew(true);
                    await AsyncStorage.setItem('last_seen_version', APP_VERSION);
                }
            } catch (e) {
                console.error('Version check error:', e);
            }
        };
        checkVersion();
    }, []);

    const getWeatherCondition = (code) => {
        if (code === 0) return 'Clear Sky';
        if (code >= 1 && code <= 3) return 'Partly Cloudy';
        if (code >= 45 && code <= 48) return 'Foggy';
        if (code >= 51 && code <= 67) return 'Rainy';
        if (code >= 71 && code <= 77) return 'Snowy';
        if (code >= 80 && code <= 82) return 'Rain Showers';
        if (code >= 95) return 'Thunderstorm';
        return 'Cloudy'; // Default
    };

    // Fetch UV + Weather + City + Hourly UV
    const fetchWeatherAndUV = async (latitude, longitude) => {
        try {
            const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=uv_index,temperature_2m,weather_code,wind_speed_10m,relative_humidity_2m&hourly=uv_index&daily=precipitation_probability_max&timezone=auto`;
            const response = await fetch(url);
            const data = await response.json();

            let cityName = 'Unknown Location';
            try {
                const addresses = await Location.reverseGeocodeAsync({ latitude, longitude });
                if (addresses && addresses.length > 0) {
                    cityName = addresses[0].city || addresses[0].subregion || addresses[0].region || 'Unknown Location';
                }
            } catch (geoError) {
                console.warn('Geocoding failed:', geoError);
            }

            if (data.current) {
                // Process hourly UV for today
                let hourlyData = [];
                if (data.hourly?.uv_index && data.hourly?.time) {
                    hourlyData = data.hourly.time
                        .map((t, i) => ({ hour: new Date(t).getHours(), uv: data.hourly.uv_index[i] }))
                        .filter(h => h.hour >= 6 && h.hour <= 20)
                        .slice(0, 15);
                }
                return {
                    uv: data.current.uv_index,
                    temp: data.current.temperature_2m,
                    code: data.current.weather_code,
                    windSpeed: data.current.wind_speed_10m,
                    humidity: data.current.relative_humidity_2m,
                    rainChance: data.daily?.precipitation_probability_max?.[0] || 0,
                    city: cityName,
                    hourlyUV: hourlyData,
                };
            }
            return null;
        } catch (error) {
            console.error('Error fetching weather data:', error);
            return null;
        }
    };

    // Double tap to exit logic
    useFocusEffect(
        useCallback(() => {
            let lastBackPress = 0;
            const onBackPress = () => {
                const now = Date.now();
                if (now - lastBackPress < 2000) {
                    BackHandler.exitApp();
                    return true;
                }
                lastBackPress = now;
                if (Platform.OS === 'android') {
                    ToastAndroid.show('Press back again to exit', ToastAndroid.SHORT);
                }
                return true;
            };
            const backHandler = BackHandler.addEventListener('hardwareBackPress', onBackPress);
            return () => backHandler.remove();
        }, [])
    );

    // AppState listener
    useEffect(() => {
        const appStateSubscription = AppState.addEventListener('change', async (nextAppState) => {
            if (nextAppState === 'active') {
                const activeTimer = await getActiveTimer();
                if (activeTimer && activeTimer.endTimestamp) {
                    const now = Date.now();
                    const remaining = Math.max(0, Math.ceil((activeTimer.endTimestamp - now) / 1000));
                    if (remaining > 0) {
                        setEndTimestamp(activeTimer.endTimestamp);
                        setTimeLeft(remaining);
                        notificationIdRef.current = activeTimer.notificationId;
                        setHasStarted(true);
                        setIsActive(true);
                    } else {
                        await clearActiveTimer();
                        if (!hasStarted) handleTimerComplete();
                    }
                }
            }
        });
        return () => appStateSubscription.remove();
    }, [hasStarted]);

    // Schedule Daily Reminder
    const updateDailyNotification = useCallback(async () => {
        try {
            if (!auth.currentUser) return;
            const logs = await fetchSessions(auth.currentUser.uid);
            const today = new Date().toISOString().split('T')[0];
            const hasSessionToday = logs.some(log => log.date.startsWith(today));

            const scheduled = await getScheduledNotifications();
            const dailyId = scheduled.find(n => n.content?.title?.includes('Daily Sun Goal'))?.identifier;
            if (dailyId) await cancelNotification(dailyId);

            const content = hasSessionToday ? {
                title: 'Daily Sun Goal 🌞',
                body: 'Great job meeting your sunlight goal today!',
            } : {
                title: 'Daily Sun Goal 🌙',
                body: "You missed today's goal. Let's try again tomorrow!",
            };

            await scheduleDailyNotification(content.title, content.body, 18, 0);
        } catch (e) {
            console.log('Schedule error', e);
        }
    }, []);

    useEffect(() => {
        updateDailyNotification();
    }, [updateDailyNotification]);

    // Initialize data
    useEffect(() => {
        initializeData();
        const restoreTimer = async () => {
            const activeTimer = await getActiveTimer();
            if (activeTimer) {
                if (activeTimer.endTimestamp > Date.now()) {
                    setEndTimestamp(activeTimer.endTimestamp);
                    notificationIdRef.current = activeTimer.notificationId;
                    setHasStarted(true);
                    setIsActive(true);
                } else {
                    await clearActiveTimer();
                    setTimeout(() => handleTimerComplete(), 500);
                }
            }
        };
        restoreTimer();
    }, []);

    useFocusEffect(
        useCallback(() => {
            initializeData();
        }, [])
    );

    useEffect(() => {
        if (uvIndex !== null && skinType !== null) {
            const newSafeTime = calculateSafeTime(uvIndex, skinType, isCloudy, spfLevel);
            setSafeMinutes(newSafeTime);
            if (!hasStarted && !isActive) {
                setTimeLeft(newSafeTime * 60);
            }
        }
    }, [uvIndex, skinType, isCloudy, spfLevel, hasStarted]);

    // Sunscreen Reapply Timer Effect
    useEffect(() => {
        if (reapplyEndTimestamp) {
            reapplyIntervalRef.current = setInterval(() => {
                const remaining = Math.max(0, Math.ceil((reapplyEndTimestamp - Date.now()) / 1000));
                setReapplyTimeLeft(remaining);
                if (remaining <= 0) {
                    clearInterval(reapplyIntervalRef.current);
                    // Timer expired — alert user
                    Alert.alert('🧴 Reapply Sunscreen!', 'It has been 2 hours since you applied sunscreen. Reapply now for continued protection.');
                }
            }, 1000);
        } else {
            if (reapplyIntervalRef.current) clearInterval(reapplyIntervalRef.current);
        }
        return () => {
            if (reapplyIntervalRef.current) clearInterval(reapplyIntervalRef.current);
        };
    }, [reapplyEndTimestamp]);

    useEffect(() => {
        if (isActive && endTimestamp) {
            intervalRef.current = setInterval(() => {
                const remaining = Math.max(0, Math.ceil((endTimestamp - Date.now()) / 1000));
                setTimeLeft(remaining);
                if (remaining <= 0) {
                    if (intervalRef.current) clearInterval(intervalRef.current);
                    handleTimerComplete();
                }
            }, 1000);
        } else {
            if (intervalRef.current) clearInterval(intervalRef.current);
        }
        return () => {
            if (intervalRef.current) clearInterval(intervalRef.current);
        };
    }, [isActive, endTimestamp]);

    const initializeData = async () => {
        try {
            const settings = await getUserSettings();
            setSkinType(settings.skinType || 3);

            const prefs = await getDefaultPreferences();
            if (prefs.spfLevel) {
                setSpfLevel(prefs.spfLevel);
            } else if (prefs.sunscreen === true) {
                setSpfLevel(30); // Legacy fallback
            }

            const manualUV = await getManualUV();
            if (manualUV !== null && manualUV !== undefined) {
                setUvIndex(manualUV);
                setIsManualData(true);
                setLoading(false);
                return;
            }
            setIsManualData(false);

            const { status } = await Location.requestForegroundPermissionsAsync();
            await requestNotificationPermissions();

            if (status !== 'granted') {
                Alert.alert('Location Permission Required');
                setUvIndex(5);
                setLoading(false);
                return;
            }

            const currentLocation = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
            const weather = await fetchWeatherAndUV(currentLocation.coords.latitude, currentLocation.coords.longitude);

            if (weather) {
                setUvIndex(weather.uv);
                if (weather.hourlyUV) setHourlyUV(weather.hourlyUV);
                setWeatherData({
                    city: weather.city,
                    temperature: weather.temp,
                    condition: getWeatherCondition(weather.code),
                    uvIndex: weather.uv,
                    windSpeed: weather.windSpeed,
                    humidity: weather.humidity,
                    rainChance: weather.rainChance
                });
            } else {
                if (Platform.OS === 'android') ToastAndroid.show('Could not fetch data.', ToastAndroid.LONG);
                setUvIndex(5);
            }
            setLoading(false);
        } catch (error) {
            console.error('Error initializing data:', error);
            setUvIndex(5);
            setLoading(false);
        }
    };

    const handleTimerComplete = async () => {
        setIsActive(false);
        setIsSessionComplete(true);
        if (intervalRef.current) clearInterval(intervalRef.current);

        try { await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); } catch (e) { }
        await clearActiveTimer();

        try {
            if (notificationIdRef.current) await cancelNotification(notificationIdRef.current);
            await scheduleImmediateNotification('☀️ Sun Session Complete!', 'Your safe sun session is complete. Stay protected!');
        } catch (e) { }

        if (auth.currentUser) {
            const scoreData = calculateExposureScore(uvIndex, safeMinutes, skinType, isCloudy, spfLevel);
            await saveSessionToFirestore(auth.currentUser.uid, {
                uvIndex,
                duration: safeMinutes,
                exposureTime: safeMinutes,
                skinType,
                isCloudy,
                spfLevel,
                exposureScore: scoreData.score,
                date: new Date().toISOString(),
            });
            await updateDailySession(auth.currentUser.uid);
            setIsDailyLimitReached(true);
            await updateDailyNotification();
            Alert.alert("Daily Limit Reached", "Your sun exposure session for today is finished.", [{ text: "OK" }]);
        }
    };

    const startTimer = async () => {
        if (isDailyLimitReached) {
            Alert.alert("Daily Limit Reached", "Your sun exposure session for today is finished.");
            return;
        }
        const endTime = Date.now() + (timeLeft * 1000);
        setEndTimestamp(endTime);
        setIsActive(true);
        setHasStarted(true);

        try {
            if (notificationIdRef.current) await cancelNotification(notificationIdRef.current);
            const id = await scheduleNotificationAtDate('⏰ Time\'s Up!', 'Your safe sun exposure time is complete.', new Date(endTime));
            notificationIdRef.current = id;
            await setActiveTimer(endTime, id);
            await scheduleImmediateNotification('Sun Timer Running ☀️', `Ends at ${new Date(endTime).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true })}`, { sound: false });
        } catch (e) { }
    };

    const stopTimer = async () => {
        setIsActive(false);
        setEndTimestamp(null);
        await clearActiveTimer();
        if (notificationIdRef.current) {
            await cancelNotification(notificationIdRef.current);
            notificationIdRef.current = null;
        }
    };

    const resetTimer = async () => {
        setIsActive(false);
        setEndTimestamp(null);
        setHasStarted(false);
        setIsSessionComplete(false);
        await clearActiveTimer();
        setTimeLeft(safeMinutes * 60);
        if (notificationIdRef.current) {
            await cancelNotification(notificationIdRef.current);
            notificationIdRef.current = null;
        }
    };

    const handleStartNewSession = async () => {
        setIsSessionComplete(false);
        setHasStarted(false);
        setTimeLeft(safeMinutes * 60);
        setTimeout(() => startTimer(), 300);
    };

    const handleDismissOverlay = () => {
        setIsSessionComplete(false);
        setHasStarted(false);
        setTimeLeft(safeMinutes * 60);
    };

    const recommendation = useMemo(() => {
        if (uvIndex === null) return null;
        const condition = weatherData?.condition || 'Clear Sky';
        const temp = weatherData?.temperature || 25;
        return getSmartRecommendation(uvIndex, skinType, condition, temp);
    }, [uvIndex, skinType, weatherData]);

    if (loading) {
        return (
            <SafeAreaView style={styles.container}>
                <ActivityIndicator size="large" color="#FF6F00" />
            </SafeAreaView>
        );
    }

    const uvCategory = getUVCategory(uvIndex || 0);
    const minutes = Math.floor(timeLeft / 60);
    const seconds = timeLeft % 60;
    const formattedTime = `${minutes}:${seconds.toString().padStart(2, '0')}`;


    return (
        <SafeAreaView style={styles.container}>
            <LinearGradient
                colors={isDark ? GRADIENTS.night : ['#FFF3E0', '#FFE0B2']}
                style={StyleSheet.absoluteFillObject}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                opacity={isDark ? 0.9 : 1}
            />

            <ScrollView
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}
            >
                {/* 1. Header */}
                <View style={styles.header}>
                    <Text style={styles.appTitle}>Suntime</Text>
                </View>

                {/* 2. Weather Card */}
                {weatherData && (
                    <View style={styles.weatherContainer}>
                        <WeatherCard weatherData={weatherData} loading={false} />
                    </View>
                )}

                {/* 3.5 Hourly UV Forecast */}
                {hourlyUV.length > 0 && (
                    <View style={styles.hourlyContainer}>
                        <Text style={styles.hourlyTitle}>TODAY'S UV FORECAST</Text>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                            {hourlyUV.map((h, i) => {
                                const isNow = h.hour === new Date().getHours();
                                return (
                                    <View key={i} style={[
                                        styles.hourlyBlock,
                                        isNow && { borderColor: '#FF6D00', borderWidth: 2 },
                                    ]}>
                                        <Text style={styles.hourlyHour}>
                                            {h.hour > 12 ? `${h.hour - 12}PM` : h.hour === 12 ? '12PM' : `${h.hour}AM`}
                                        </Text>
                                        <View style={[
                                            styles.hourlyDot,
                                            { backgroundColor: getScaleColor(Math.round(h.uv)) }
                                        ]}>
                                            <Text style={styles.hourlyUVText}>{h.uv.toFixed(0)}</Text>
                                        </View>
                                        {isNow && <Text style={{ fontSize: 8, color: '#FF6D00', fontWeight: 'bold' }}>NOW</Text>}
                                    </View>
                                );
                            })}
                        </ScrollView>
                    </View>
                )}

                {/* 3.6 Best Time to Go Out */}
                {hourlyUV.length > 0 && (() => {
                    const nowHour = new Date().getHours();
                    const futureHours = hourlyUV.filter(h => h.hour >= nowHour && h.uv >= 2 && h.uv <= 6);
                    const bestH = futureHours.length > 0
                        ? futureHours.reduce((a, b) => Math.abs(a.uv - 4) < Math.abs(b.uv - 4) ? a : b)
                        : null;
                    if (!bestH) return null;
                    const fmtH = bestH.hour > 12 ? `${bestH.hour - 12}:00 PM` : bestH.hour === 12 ? '12:00 PM' : `${bestH.hour}:00 AM`;
                    return (
                        <View style={styles.bestTimeCard}>
                            <Text style={{ fontSize: 20, marginRight: 10 }}>🎯</Text>
                            <View style={{ flex: 1 }}>
                                <Text style={styles.bestTimeTitle}>Best Time to Go Out</Text>
                                <Text style={styles.bestTimeValue}>{fmtH} · UV {bestH.uv.toFixed(1)}</Text>
                            </View>
                            <Text style={{ fontSize: 10, color: '#66BB6A', fontWeight: '600' }}>Optimal for Vit D</Text>
                        </View>
                    );
                })()}

                {/* 4. UV Index Card */}
                <View style={styles.uvIndexCard}>
                    <Text style={styles.uvIndexLabel}>UV INDEX</Text>
                    <Text style={[styles.uvIndexValue, { color: uvCategory.color }]}>
                        {(uvIndex || 0).toFixed(1)}
                    </Text>
                    <Text style={[styles.uvIndexStatus, { color: uvCategory.color }]}>
                        {uvCategory.level}
                    </Text>
                </View>

                {/* 5. Safe Time Card */}
                <View style={styles.safeTimeCard}>
                    <View style={styles.timerDisplay}>
                        <Text style={styles.timerText}>{formattedTime}</Text>
                        <Text style={styles.timerSubText}>SAFE TIME</Text>
                    </View>

                    <View style={styles.timerButtonContainer}>
                        {!isActive ? (
                            <TouchableOpacity style={styles.timerButton} onPress={startTimer}>
                                <Text style={styles.timerButtonText}>
                                    {isDailyLimitReached ? 'Daily Limit Reached (100%)' : hasStarted ? 'Resume' : 'Start Timer'}
                                </Text>
                            </TouchableOpacity>
                        ) : (
                            <View style={{ flexDirection: 'row', gap: 10 }}>
                                <TouchableOpacity style={[styles.timerButton, { flex: 1, backgroundColor: '#FFA726' }]} onPress={stopTimer}>
                                    <Text style={styles.timerButtonText}>Pause</Text>
                                </TouchableOpacity>
                                <TouchableOpacity style={[styles.timerButton, { flex: 1, backgroundColor: '#E0E0E0' }]} onPress={resetTimer}>
                                    <Text style={[styles.timerButtonText, { color: '#333' }]}>Reset</Text>
                                </TouchableOpacity>
                            </View>
                        )}
                    </View>
                </View>

                {/* 5.1 Environment Toggle */}
                <View style={styles.togglesRow}>
                    <TouchableOpacity
                        style={[styles.toggleButton, isCloudy && styles.toggleButtonActive]}
                        onPress={() => setIsCloudy(!isCloudy)}
                        disabled={isActive}
                    >
                        <Text style={[styles.toggleButtonText, isCloudy && { color: '#FF6F00' }]}>☁️ Cloudy</Text>
                    </TouchableOpacity>
                </View>

                {/* 5.2 SPF Selector */}
                <View style={styles.spfSection}>
                    <Text style={styles.spfSectionTitle}>🧴 SUNSCREEN SPF</Text>
                    <View style={styles.spfRow}>
                        {[0, 15, 30, 50, 100].map(spf => {
                            const isSelected = spfLevel === spf;
                            const label = spf === 0 ? 'None' : spf === 100 ? '50+' : `SPF ${spf}`;
                            return (
                                <TouchableOpacity
                                    key={spf}
                                    style={[styles.spfChip, isSelected && styles.spfChipActive]}
                                    onPress={() => {
                                        setSpfLevel(spf);
                                        if (spf > 0 && !reapplyEndTimestamp) {
                                            setReapplyEndTimestamp(Date.now() + 7200000);
                                            setReapplyTimeLeft(7200);
                                        } else if (spf === 0) {
                                            setReapplyEndTimestamp(null);
                                            setReapplyTimeLeft(null);
                                        }
                                    }}
                                    disabled={isActive}
                                >
                                    <Text style={[styles.spfChipText, isSelected && styles.spfChipTextActive]}>{label}</Text>
                                </TouchableOpacity>
                            );
                        })}
                    </View>
                    {spfLevel > 0 && (
                        <Text style={styles.spfHint}>
                            Effective protection: ~{Math.round(Math.sqrt(spfLevel) * 10) / 10}× (Beer-Lambert adjusted)
                        </Text>
                    )}
                </View>

                {/* 7. Safe Exposure Info Card */}
                <View style={styles.exposureInfoCard}>
                    <View style={styles.exposureInfoBorder} />
                    <Text style={styles.exposureInfoText}>
                        Your safe sun exposure time: <Text style={{ fontWeight: 'bold', color: '#E65100' }}>{safeMinutes} minutes</Text>
                    </Text>
                </View>

                {/* 7.1 Sunscreen Reapply Timer */}
                {reapplyTimeLeft !== null && reapplyTimeLeft > 0 && (
                    <View style={[styles.reapplyBanner, reapplyTimeLeft < 900 && styles.reapplyBannerUrgent]}>
                        <Text style={{ fontSize: 18, marginRight: 8 }}>🧴</Text>
                        <View style={{ flex: 1 }}>
                            <Text style={[styles.reapplyTitle, reapplyTimeLeft < 900 && { color: '#D32F2F' }]}>
                                Reapply in {Math.floor(reapplyTimeLeft / 3600)}:{String(Math.floor((reapplyTimeLeft % 3600) / 60)).padStart(2, '0')}:{String(reapplyTimeLeft % 60).padStart(2, '0')}
                            </Text>
                            <Text style={styles.reapplySubtext}>
                                {reapplyTimeLeft < 900 ? 'Reapply soon for continued protection!' : 'Sunscreen effectiveness decreases over time'}
                            </Text>
                        </View>
                        <TouchableOpacity
                            style={styles.reapplyResetBtn}
                            onPress={() => {
                                setReapplyEndTimestamp(Date.now() + 7200000);
                                setReapplyTimeLeft(7200);
                            }}
                        >
                            <Text style={styles.reapplyResetText}>Reapplied ✓</Text>
                        </TouchableOpacity>
                    </View>
                )}
                {reapplyTimeLeft !== null && reapplyTimeLeft <= 0 && (
                    <TouchableOpacity
                        style={[styles.reapplyBanner, styles.reapplyBannerUrgent]}
                        onPress={() => {
                            setReapplyEndTimestamp(Date.now() + 7200000);
                            setReapplyTimeLeft(7200);
                        }}
                    >
                        <Text style={{ fontSize: 18, marginRight: 8 }}>⚠️</Text>
                        <View style={{ flex: 1 }}>
                            <Text style={[styles.reapplyTitle, { color: '#D32F2F' }]}>Sunscreen expired!</Text>
                            <Text style={styles.reapplySubtext}>Tap to mark as reapplied</Text>
                        </View>
                    </TouchableOpacity>
                )}

                {/* 7.2 Protection Advisory */}
                {recommendation && (
                    <View style={[styles.advisoryCard, { borderLeftColor: recommendation.color }]}>
                        <View style={[styles.advisoryAccent, { backgroundColor: recommendation.color + '15' }]} />
                        <View style={styles.advisoryContent}>
                            <View style={styles.advisoryHeaderRow}>
                                <Text style={{ fontSize: 22 }}>
                                    {uvIndex <= 2 ? '🛡️' : uvIndex <= 5 ? '⚡' : uvIndex <= 7 ? '🔥' : '☢️'}
                                </Text>
                                <View style={{ flex: 1, marginLeft: 10 }}>
                                    <Text style={[styles.advisoryTitle, { color: recommendation.color }]}>
                                        {recommendation.title}
                                    </Text>
                                    <Text style={styles.advisoryText}>{recommendation.text}</Text>
                                </View>
                            </View>
                            {recommendation.accessories.length > 0 && (
                                <View style={styles.gearRow}>
                                    {recommendation.accessories.map((acc, i) => (
                                        <View key={i} style={[styles.gearBadge, { borderColor: recommendation.color + '33' }]}>
                                            <Text style={styles.gearEmoji}>{ACCESSORY_EMOJI[acc] || '•'}</Text>
                                            <Text style={styles.gearLabel}>{acc}</Text>
                                        </View>
                                    ))}
                                </View>
                            )}
                        </View>
                    </View>
                )}


                {/* 7.5 Vitamin D Optimizer */}
                {vitDInfo && vitDInfo.canProduce !== false && (
                    <View style={styles.vitDCard}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                            <Text style={{ fontSize: 22, marginRight: 8 }}>💊</Text>
                            <Text style={styles.vitDTitle}>Vitamin D Optimizer</Text>
                        </View>
                        <View style={styles.vitDProgressBg}>
                            <View style={[
                                styles.vitDProgressFill,
                                { width: `${vitDInfo.percentComplete || 0}%` }
                            ]} />
                        </View>
                        <Text style={styles.vitDMessage}>{vitDInfo.message}</Text>
                        <Text style={styles.vitDSubtext}>
                            Goal: ~{vitDInfo.dailyGoalIU} IU · {vitDInfo.note}
                        </Text>
                    </View>
                )}
                {vitDInfo && !vitDInfo.canProduce && (
                    <View style={[styles.vitDCard, { opacity: 0.7 }]}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                            <Text style={{ fontSize: 22, marginRight: 8 }}>🌙</Text>
                            <Text style={styles.vitDTitle}>Vitamin D</Text>
                        </View>
                        <Text style={styles.vitDSubtext}>{vitDInfo.note}</Text>
                    </View>
                )}

                {/* 8. Risk Level Guide */}
                <View style={styles.riskGuideCard}>
                    <Text style={styles.riskGuideTitle}>Risk Level Guide</Text>
                    {RISK_LEVELS.map((item, index) => (
                        <View key={index} style={styles.riskRow}>
                            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                <View style={[styles.riskDot, { backgroundColor: item.color }]} />
                                <Text style={styles.riskRange}>{item.range}</Text>
                            </View>
                            <Text style={[styles.riskLevel, { color: item.color }]}>{item.level}</Text>
                        </View>
                    ))}
                </View>

                {/* 9. Disclaimer */}
                <View style={styles.disclaimerBanner}>
                    <Text style={styles.disclaimerText}>
                        ⚠️ Estimates only. Not medical advice.
                    </Text>
                </View>

                <View style={{ height: 100 }} />
            </ScrollView>

            {isSessionComplete && (
                <SessionCompleteOverlay
                    visible={isSessionComplete}
                    onStartNew={handleStartNewSession}
                    onDismiss={handleDismissOverlay}
                />
            )}
        </SafeAreaView>
    );
}

const getStyles = (colors, isDark) => StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: isDark ? colors.background : '#FFF3E0',
    },
    scrollContent: {
        padding: SPACING.md,
    },
    header: {
        marginBottom: SPACING.md,
        marginTop: SPACING.sm,
    },
    appTitle: {
        fontSize: 24,
        fontWeight: 'bold',
        color: isDark ? colors.primary : '#FF6F00',
    },
    weatherContainer: {
        marginBottom: SPACING.lg,
    },
    spectrumContainer: {
        alignItems: 'center',
        marginBottom: SPACING.md,
    },
    spectrumLabel: {
        fontSize: 12,
        fontWeight: '600',
        color: colors.textSecondary,
        marginBottom: 8,
        letterSpacing: 1,
        textTransform: 'uppercase'
    },
    spectrumRow: {
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        gap: 4,
        flexWrap: 'wrap'
    },
    spectrumDot: {
        width: 24,
        height: 24,
        borderRadius: 12,
        justifyContent: 'center',
        alignItems: 'center',
    },
    spectrumDotActive: {
        borderWidth: 2,
        borderColor: colors.text,
        transform: [{ scale: 1.2 }]
    },
    spectrumText: {
        fontSize: 10,
        fontWeight: 'bold',
        color: '#FFF'
    },
    uvIndexCard: {
        backgroundColor: isDark ? colors.cardBackground : '#212121',
        borderRadius: 20,
        padding: 20,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: SPACING.lg,
        height: 100,
        ...SHADOWS.medium,
        borderWidth: isDark ? 1 : 0,
        borderColor: isDark ? colors.border : 'transparent',
    },
    uvIndexLabel: {
        color: isDark ? colors.textSecondary : '#BDBDBD',
        fontSize: 12,
        fontWeight: 'bold',
        letterSpacing: 1,
        marginBottom: 4,
    },
    uvIndexValue: {
        fontSize: 40,
        fontWeight: 'bold',
        marginBottom: 4,
        fontVariant: ['tabular-nums'],
    },
    uvIndexStatus: {
        fontSize: 18,
        fontWeight: '600',
    },
    // Protection Advisory Card (Enhanced)
    advisoryCard: {
        backgroundColor: isDark ? colors.cardBackground : '#FFFFFF',
        borderRadius: 14,
        marginBottom: SPACING.md,
        borderLeftWidth: 5,
        overflow: 'hidden',
        ...SHADOWS.medium,
        borderWidth: isDark ? 1 : 0,
        borderColor: isDark ? colors.border : 'transparent',
    },
    advisoryAccent: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        height: '100%',
    },
    advisoryContent: {
        padding: 14,
    },
    advisoryHeaderRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
    },
    advisoryTitle: {
        fontSize: 16,
        fontWeight: 'bold',
        marginBottom: 3,
    },
    advisoryText: {
        fontSize: 12,
        color: colors.textSecondary,
        lineHeight: 18,
    },
    gearRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        marginTop: 10,
        gap: 6,
    },
    gearBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: isDark ? colors.backgroundLight : '#F8F8F8',
        borderRadius: 16,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderWidth: 1,
    },
    gearEmoji: {
        fontSize: 14,
        marginRight: 5,
    },
    gearLabel: {
        fontSize: 11,
        fontWeight: '600',
        color: colors.text,
    },
    safeTimeCard: {
        backgroundColor: isDark ? colors.cardBackground : '#FFFFFF',
        borderRadius: 16,
        padding: 12,
        alignItems: 'center',
        marginBottom: SPACING.md,
        ...SHADOWS.medium,
        borderWidth: isDark ? 1 : 0,
        borderColor: isDark ? colors.border : 'transparent',
    },
    timerDisplay: {
        alignItems: 'center',
        marginBottom: 12,
    },
    timerText: {
        fontSize: 36,
        fontWeight: 'bold',
        color: colors.text,
        fontVariant: ['tabular-nums'],
    },
    timerSubText: {
        fontSize: 12,
        fontWeight: 'bold',
        color: colors.textSecondary,
        marginTop: -4,
        letterSpacing: 1,
    },
    timerButtonContainer: {
        width: '100%',
    },
    timerButton: {
        backgroundColor: colors.primary,
        borderRadius: 10,
        paddingVertical: 12,
        alignItems: 'center',
        width: '100%',
        ...SHADOWS.small,
    },
    timerButtonText: {
        color: '#FFFFFF', // Always white on primary button
        fontSize: 16,
        fontWeight: 'bold',
    },
    togglesRow: {
        flexDirection: 'row',
        gap: SPACING.md,
        marginBottom: SPACING.lg,
    },
    toggleButton: {
        flex: 1,
        backgroundColor: isDark ? colors.cardBackground : '#FFFFFF',
        borderRadius: 12,
        paddingVertical: 12,
        alignItems: 'center',
        justifyContent: 'center',
        ...SHADOWS.small,
        borderWidth: isDark ? 1 : 0,
        borderColor: isDark ? colors.border : 'transparent',
    },
    toggleButtonActive: {
        borderWidth: 2,
        borderColor: colors.primary,
    },
    toggleButtonText: {
        fontSize: 15,
        fontWeight: '600',
        color: colors.text,
    },

    // SPF Selector
    spfSection: {
        marginBottom: SPACING.md,
    },
    spfSectionTitle: {
        fontSize: 11,
        fontWeight: '700',
        color: colors.textSecondary,
        letterSpacing: 1,
        marginBottom: 8,
    },
    spfRow: {
        flexDirection: 'row',
        gap: 8,
    },
    spfChip: {
        flex: 1,
        backgroundColor: isDark ? colors.cardBackground : '#FFFFFF',
        borderRadius: 10,
        paddingVertical: 10,
        alignItems: 'center',
        justifyContent: 'center',
        ...SHADOWS.small,
        borderWidth: isDark ? 1 : 0,
        borderColor: isDark ? colors.border : 'transparent',
    },
    spfChipActive: {
        borderWidth: 2,
        borderColor: '#FF6F00',
        backgroundColor: isDark ? '#2A1A00' : '#FFF3E0',
    },
    spfChipText: {
        fontSize: 12,
        fontWeight: '600',
        color: colors.text,
    },
    spfChipTextActive: {
        color: '#FF6F00',
        fontWeight: 'bold',
    },
    spfHint: {
        fontSize: 10,
        color: colors.textSecondary,
        marginTop: 6,
        textAlign: 'center',
        fontStyle: 'italic',
    },

    // Sunscreen Reapply Banner
    reapplyBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: isDark ? '#1A2A00' : '#F1F8E9',
        borderRadius: 12,
        padding: 12,
        marginBottom: SPACING.md,
        borderWidth: 1,
        borderColor: isDark ? '#66BB6A33' : '#C8E6C9',
    },
    reapplyBannerUrgent: {
        backgroundColor: isDark ? '#3A0A0A' : '#FFEBEE',
        borderColor: isDark ? '#D32F2F33' : '#FFCDD2',
    },
    reapplyTitle: {
        fontSize: 14,
        fontWeight: 'bold',
        color: '#66BB6A',
        fontVariant: ['tabular-nums'],
    },
    reapplySubtext: {
        fontSize: 10,
        color: colors.textSecondary,
        marginTop: 2,
    },
    reapplyResetBtn: {
        backgroundColor: isDark ? '#1B5E20' : '#66BB6A',
        borderRadius: 8,
        paddingHorizontal: 10,
        paddingVertical: 6,
    },
    reapplyResetText: {
        color: '#FFF',
        fontSize: 11,
        fontWeight: 'bold',
    },

    // Clothing Coverage
    clothingSection: {
        marginBottom: SPACING.md,
    },
    clothingSectionTitle: {
        fontSize: 11,
        fontWeight: '700',
        color: colors.textSecondary,
        letterSpacing: 1,
        marginBottom: 8,
    },
    clothingRow: {
        flexDirection: 'row',
        gap: 10,
    },
    clothingChip: {
        flex: 1,
        backgroundColor: isDark ? colors.cardBackground : '#FFFFFF',
        borderRadius: 12,
        paddingVertical: 10,
        alignItems: 'center',
        justifyContent: 'center',
        ...SHADOWS.small,
        borderWidth: isDark ? 1 : 0,
        borderColor: isDark ? colors.border : 'transparent',
    },
    clothingChipActive: {
        borderWidth: 2,
        borderColor: '#42A5F5',
        backgroundColor: isDark ? '#0A1A2A' : '#E3F2FD',
    },
    clothingEmoji: {
        fontSize: 20,
        marginBottom: 4,
    },
    clothingLabel: {
        fontSize: 11,
        fontWeight: '600',
        color: colors.text,
    },
    clothingLabelActive: {
        color: '#42A5F5',
        fontWeight: 'bold',
    },
    clothingBoost: {
        fontSize: 9,
        color: '#42A5F5',
        fontWeight: 'bold',
        marginTop: 2,
    },

    exposureInfoCard: {
        backgroundColor: isDark ? colors.cardBackground : '#FFFFFF',
        borderRadius: 12,
        padding: 16,
        marginBottom: SPACING.lg,
        flexDirection: 'row',
        alignItems: 'center',
        overflow: 'hidden',
        position: 'relative',
        ...SHADOWS.small,
        borderWidth: isDark ? 1 : 0,
        borderColor: isDark ? colors.border : 'transparent',
    },
    exposureInfoBorder: {
        position: 'absolute',
        left: 0,
        top: 0,
        bottom: 0,
        width: 6,
        backgroundColor: colors.primary,
    },
    exposureInfoText: {
        fontSize: 15,
        color: colors.text,
        marginLeft: 8,
    },
    riskGuideCard: {
        backgroundColor: isDark ? colors.cardBackground : '#FFFFFF',
        borderRadius: 20,
        padding: 14,
        marginBottom: SPACING.lg,
        ...SHADOWS.small,
        borderWidth: isDark ? 1 : 0,
        borderColor: isDark ? colors.border : 'transparent',
    },
    riskGuideTitle: {
        fontSize: 18,
        fontWeight: 'bold',
        marginBottom: 16,
        color: colors.text,
    },
    riskRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 12,
    },
    riskRangeContainer: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    riskDot: {
        width: 10,
        height: 10,
        borderRadius: 5,
        marginRight: 10,
    },
    riskRange: {
        fontSize: 14,
        fontWeight: '600',
        color: colors.textSecondary,
    },
    riskLevel: {
        fontSize: 14,
        fontWeight: 'bold',
    },
    disclaimerBanner: {
        backgroundColor: '#1E3A8A',
        borderRadius: 12,
        padding: 16,
        alignItems: 'center',
        marginBottom: SPACING.xl,
    },
    disclaimerText: {
        color: '#FFFFFF',
        fontSize: 12,
        opacity: 0.9,
    },
    // Hourly UV Forecast
    hourlyContainer: {
        marginBottom: SPACING.lg,
    },
    hourlyTitle: {
        fontSize: 12,
        fontWeight: '600',
        color: colors.textSecondary,
        marginBottom: 10,
        letterSpacing: 1,
        textTransform: 'uppercase',
    },
    hourlyBlock: {
        alignItems: 'center',
        marginRight: 8,
        paddingVertical: 8,
        paddingHorizontal: 6,
        borderRadius: 12,
        backgroundColor: isDark ? colors.cardBackground : '#FFFFFF',
        minWidth: 48,
        borderWidth: 1,
        borderColor: isDark ? colors.border : '#E0E0E0',
    },
    hourlyHour: {
        fontSize: 10,
        fontWeight: '600',
        color: colors.textSecondary,
        marginBottom: 6,
    },
    hourlyDot: {
        width: 28,
        height: 28,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
    },
    hourlyUVText: {
        fontSize: 11,
        fontWeight: 'bold',
        color: '#FFF',
    },
    // Vitamin D Optimizer
    vitDCard: {
        backgroundColor: isDark ? colors.cardBackground : '#FFFFFF',
        borderRadius: 16,
        padding: 12,
        marginBottom: SPACING.md,
        ...SHADOWS.small,
        borderWidth: isDark ? 1 : 0,
        borderColor: isDark ? colors.border : 'transparent',
    },
    vitDTitle: {
        fontSize: 16,
        fontWeight: 'bold',
        color: colors.text,
    },
    vitDProgressBg: {
        height: 8,
        backgroundColor: isDark ? '#333' : '#E0E0E0',
        borderRadius: 4,
        marginBottom: 10,
        overflow: 'hidden',
    },
    vitDProgressFill: {
        height: 8,
        backgroundColor: '#4CAF50',
        borderRadius: 4,
    },
    vitDMessage: {
        fontSize: 14,
        fontWeight: '600',
        color: '#FF6D00',
        marginBottom: 4,
    },
    vitDSubtext: {
        fontSize: 11,
        color: colors.textSecondary,
    },
    // Best Time Card
    bestTimeCard: {
        backgroundColor: isDark ? colors.cardBackground : '#FFFFFF',
        borderRadius: 12,
        padding: 12,
        marginBottom: SPACING.md,
        flexDirection: 'row',
        alignItems: 'center',
        ...SHADOWS.small,
        borderWidth: isDark ? 1 : 0,
        borderColor: isDark ? colors.border : 'transparent',
        borderLeftWidth: 4,
        borderLeftColor: '#66BB6A',
    },
    bestTimeTitle: {
        fontSize: 12,
        fontWeight: '600',
        color: colors.textSecondary,
        marginBottom: 2,
    },
    bestTimeValue: {
        fontSize: 16,
        fontWeight: 'bold',
        color: colors.text,
    },
});
