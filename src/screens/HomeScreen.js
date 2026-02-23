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
    AppState,
    Modal,
    TouchableWithoutFeedback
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

import { saveSessionToFirestore, checkDailySessionLimit, updateDailySession, fetchSessions, savePreferences } from '../services/firestore';
import { auth } from '../config/firebase';
import {
    getUserSettings,
    getManualUV,
    getDefaultPreferences,
    saveDefaultPreferences,
    getActiveTimer,
    setActiveTimer,
    clearActiveTimer
} from '../utils/storage';
import { calculateSafeTime, getUVCategory, calculateExposureScore } from '../utils/sunLogic';
import { getVitDMinutesNeeded, getVitDRemaining, calculateSessionIU } from '../utils/vitaminDCalculator';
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
    const [showSpfModal, setShowSpfModal] = useState(false);

    // Timer logic
    const [timeLeft, setTimeLeft] = useState(1800);
    const [isActive, setIsActive] = useState(false);
    const [hasStarted, setHasStarted] = useState(false);
    const [isSessionComplete, setIsSessionComplete] = useState(false);
    const [endTimestamp, setEndTimestamp] = useState(null);
    const startTimestampRef = useRef(null);
    const intervalRef = useRef(null);
    const notificationIdRef = useRef(null);

    // Vitamin D IU accumulator — tracks IU produced per-second using LIVE UV
    // This ensures correct IU even when UV changes mid-session
    const accumulatedIURef = useRef(0);
    const uvIndexRef = useRef(null);
    const skinTypeRef = useRef(3);

    // Daily Limit State
    const [isDailyLimitReached, setIsDailyLimitReached] = useState(false);
    const [hourlyUV, setHourlyUV] = useState([]);
    const [vitDInfo, setVitDInfo] = useState(null);
    const [exposureScore, setExposureScore] = useState(0);

    // Check Daily Limit based on Exposure Score AND persisted session flag
    const checkDailyScore = useCallback(async () => {
        if (!auth.currentUser) return;
        try {
            // 1. Check persisted daily limit flag FIRST (survives tab switches)
            const dailyCheck = await checkDailySessionLimit(auth.currentUser.uid);
            if (!dailyCheck.allowed) {
                setIsDailyLimitReached(true);
                // Still calculate Vitamin D and session stats for display
                const logs = await fetchSessions(auth.currentUser.uid);
                if (logs) {
                    const now = new Date();
                    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
                    let todayMins = 0;
                    logs.filter(log => {
                        const logDate = new Date(log.date);
                        const logDay = new Date(logDate.getFullYear(), logDate.getMonth(), logDate.getDate());
                        return logDay.getTime() === today.getTime();
                    }).forEach(log => {
                        todayMins += (log.exposureTime || log.duration || 0);
                    });
                    if (uvIndex != null) {
                        const vitDNeeded = getVitDMinutesNeeded(uvIndex, skinType);
                        const vitDRemain = getVitDRemaining(vitDNeeded.minutesNeeded, todayMins);
                        setVitDInfo({ ...vitDNeeded, ...vitDRemain });
                    }
                }
                return; // Don't recalculate - Firestore says we're done for today
            }

            // 2. If Firestore flag not set, calculate from session scores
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
                    // Legacy sessions without saved score — estimate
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

            // Cap score at 100 — completing the timer = 100, never more
            totalScore = Math.min(Math.round(totalScore), 100);
            setExposureScore(totalScore);

            if (totalScore >= 100 || todayMins >= safeMinutes) {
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
    }, [auth.currentUser, uvIndex, skinType, safeMinutes]);

    useFocusEffect(
        useCallback(() => {
            checkDailyScore();
        }, [checkDailyScore])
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
    // Fetch UV + Weather + City + Hourly UV
    const fetchWeatherAndUV = async (latitude, longitude) => {
        let cityName = 'Unknown Location';
        let weatherDataResult = null;

        // 1. Geocoding (Independent of Weather API)
        try {
            const addresses = await Location.reverseGeocodeAsync({ latitude, longitude });
            if (addresses && addresses.length > 0) {
                const addr = addresses[0];
                // Try specific to general
                cityName = addr.city || addr.subregion || addr.region || addr.country || 'Unknown Location';
            }
        } catch (geoError) {
            console.warn('Geocoding failed:', geoError);
        }

        // 2. Weather Fetching (with 10s timeout)
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 10000);

            const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=uv_index,temperature_2m,weather_code,wind_speed_10m,relative_humidity_2m&hourly=uv_index&daily=precipitation_probability_max&timezone=auto`;
            const response = await fetch(url, { signal: controller.signal });
            clearTimeout(timeoutId);
            const data = await response.json();

            if (data.current) {
                // Process hourly UV for today
                let hourlyData = [];
                if (data.hourly?.uv_index && data.hourly?.time) {
                    hourlyData = data.hourly.time
                        .map((t, i) => ({ hour: new Date(t).getHours(), uv: data.hourly.uv_index[i] }))
                        .filter(h => h.hour >= 6 && h.hour <= 20)
                        .slice(0, 15);
                }

                weatherDataResult = {
                    uv: data.current.uv_index,
                    temp: data.current.temperature_2m,
                    code: data.current.weather_code,
                    windSpeed: data.current.wind_speed_10m,
                    humidity: data.current.relative_humidity_2m,
                    rainChance: data.daily?.precipitation_probability_max?.[0] || 0,
                    hourlyUV: hourlyData,
                };
            }
        } catch (error) {
            console.warn('Weather fetch unavailable (using defaults):', error.message);
            // Fallback weather will be used below
        }

        // 3. Return Combined Result
        if (weatherDataResult) {
            return { ...weatherDataResult, city: cityName };
        } else {
            // If API failed but we have a city, return fallback weather so we don't lose the city
            return {
                uv: 5, // Default safety
                temp: 25,
                code: 0,
                windSpeed: 0,
                humidity: 0,
                rainChance: 0,
                city: cityName,
                hourlyUV: [],
                isFallback: true
            };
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

                    // Stale timer guard — same as restoreTimer
                    if (activeTimer.savedAt && (now - activeTimer.savedAt) > 24 * 60 * 60 * 1000) {
                        await clearActiveTimer();
                        return;
                    }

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
            if (!activeTimer || !activeTimer.endTimestamp) return;

            const now = Date.now();

            // Safety check: if timer state is stale (saved > 24 hours ago), discard it.
            // This catches cases where stopTimer cleared the state but the app was killed
            // before the async write completed.
            if (activeTimer.savedAt && (now - activeTimer.savedAt) > 24 * 60 * 60 * 1000) {
                await clearActiveTimer();
                return;
            }

            if (activeTimer.endTimestamp > now) {
                // Timer is still running — restore it
                setEndTimestamp(activeTimer.endTimestamp);
                startTimestampRef.current = activeTimer.endTimestamp - (safeMinutes * 60 * 1000);
                notificationIdRef.current = activeTimer.notificationId;
                setHasStarted(true);
                setIsActive(true);
            } else {
                // Timer has expired while app was closed — complete it
                await clearActiveTimer();
                setTimeout(() => handleTimerComplete(), 500);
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

            // "500 IQ" Logic: Dynamic Time Scaling
            // If UV changes (e.g. 15min limit -> 30min limit), safely scale the REMAINING time.
            // This ensures we track "Exposure %" consistent with the user's request.
            if (safeMinutes > 0 && timeLeft > 0) {
                const oldTotalSeconds = safeMinutes * 60;
                const ratioRemaining = timeLeft / oldTotalSeconds;

                // New time left = same % of the NEW limit
                const newTimeLeft = Math.round(newSafeTime * 60 * ratioRemaining);

                console.log(`[DYNAMIC_TIMER] SafeTime: ${safeMinutes} -> ${newSafeTime}m. Ratio: ${ratioRemaining.toFixed(2)}. TimeLeft: ${timeLeft} -> ${newTimeLeft}s`);

                setTimeLeft(newTimeLeft);

                // If running, update the end timestamp immediately so the countdown jumps smoothly
                if (isActive) {
                    setEndTimestamp(Date.now() + (newTimeLeft * 1000));
                }
            } else if (!hasStarted && !isActive) {
                // If never started/reset, just set to full new time
                setTimeLeft(newSafeTime * 60);
            }

            setSafeMinutes(newSafeTime);
        }
    }, [uvIndex, skinType, isCloudy, spfLevel]); // Removed hasStarted/safeMinutes/timeLeft deps to avoid loops, relying on ref/scope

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

    // Keep refs in sync with latest state (so the interval reads fresh values)
    useEffect(() => { uvIndexRef.current = uvIndex; }, [uvIndex]);
    useEffect(() => { skinTypeRef.current = skinType; }, [skinType]);

    useEffect(() => {
        if (isActive && endTimestamp) {
            intervalRef.current = setInterval(() => {
                const remaining = Math.max(0, Math.ceil((endTimestamp - Date.now()) / 1000));
                setTimeLeft(remaining);

                // Accumulate Vitamin D IU using LIVE UV (reads ref, not stale closure)
                const currentUV = uvIndexRef.current || 0;
                const currentSkin = skinTypeRef.current || 3;
                if (currentUV >= 2) {
                    const iuRates = { 1: 100, 2: 77, 3: 56, 4: 40, 5: 29, 6: 22 };
                    const baseRate = iuRates[currentSkin] || 56;
                    const iuPerSecond = (baseRate * (currentUV / 3)) / 60;
                    accumulatedIURef.current += iuPerSecond;
                }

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
            setLoading(true);

            // 1. Setup User Settings & Preferences
            const settings = await getUserSettings();
            setSkinType(settings.skinType || 3);

            const prefs = await getDefaultPreferences();
            if (prefs.spfLevel !== undefined && prefs.spfLevel !== null) {
                setSpfLevel(prefs.spfLevel);
            } else if (prefs.sunscreen === true) {
                setSpfLevel(30);
            }

            // 2. Fetch Location & Weather (Prioritize this to populate City)
            let fetchedWeather = null;
            const { status } = await Location.requestForegroundPermissionsAsync();
            await requestNotificationPermissions();

            if (status === 'granted') {
                try {
                    const currentLocation = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
                    fetchedWeather = await fetchWeatherAndUV(currentLocation.coords.latitude, currentLocation.coords.longitude);

                    if (fetchedWeather) {
                        setUvIndex(fetchedWeather.uv);
                        if (fetchedWeather.hourlyUV) setHourlyUV(fetchedWeather.hourlyUV);
                        setWeatherData({
                            city: fetchedWeather.city,
                            temperature: fetchedWeather.temp,
                            condition: getWeatherCondition(fetchedWeather.code),
                            uvIndex: fetchedWeather.uv,
                            windSpeed: fetchedWeather.windSpeed, // Fixed typo windSpeed vs wind_speed
                            humidity: fetchedWeather.humidity,
                            rainChance: fetchedWeather.rainChance
                        });
                    }
                } catch (locError) {
                    console.log('Location fetch error:', locError);
                }
            } else {
                setUvIndex(5); // Default if no permission
            }

            // 3. Check & Apply Manual UV Override (Takes precedence over fetched UV)
            const manualUV = await getManualUV();
            if (manualUV !== null && manualUV !== undefined) {
                setUvIndex(manualUV);
                setIsManualData(true);
            } else {
                setIsManualData(false);
                // If fetch failed and no manual UV, ensure safe default
                if (!fetchedWeather && status !== 'granted') {
                    setUvIndex(5);
                }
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
            try {
                // Timer completed fully → duration IS the safe limit
                const duration = safeMinutes;

                // Timer completed = 100% of safe time used. Score IS 100. ALWAYS.
                setExposureScore(100);
                const sessionIU = accumulatedIURef.current > 0
                    ? Math.round(accumulatedIURef.current)
                    : calculateSessionIU(duration, uvIndex, skinType);
                const sessionLocation = weatherData?.city || 'Unknown Location';

                await saveSessionToFirestore(auth.currentUser.uid, {
                    uvIndex: uvIndex || 0,
                    duration,
                    exposureTime: duration,
                    skinType,
                    isCloudy,
                    spfLevel,
                    exposureScore: 100,
                    vitaminD: sessionIU,
                    location: sessionLocation,
                    date: new Date().toISOString(),
                });
                startTimestampRef.current = null;

                // Timer completing = all safe time used. ALWAYS mark daily limit reached.
                await updateDailySession(auth.currentUser.uid);
                setIsDailyLimitReached(true);
                await checkDailyScore();
                await updateDailyNotification();
            } catch (err) {
                console.error('[TIMER_COMPLETE] Save error:', err);
            }
            Alert.alert(
                'Daily Limit Reached ☀️',
                'Your safe sun exposure for today is complete. Stay protected and come back tomorrow!',
                [{ text: 'OK' }]
            );
        }
    };

    const startTimer = async () => {
        if (isDailyLimitReached) {
            Alert.alert("Daily Limit Reached", "Your sun exposure session for today is finished.");
            return;
        }
        const now = Date.now();
        const endTime = now + (timeLeft * 1000);
        startTimestampRef.current = now;
        accumulatedIURef.current = 0; // Reset IU accumulator for new session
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
        if (intervalRef.current) clearInterval(intervalRef.current);

        // CRITICAL: Clear persisted timer state FIRST
        await clearActiveTimer();
        if (notificationIdRef.current) {
            await cancelNotification(notificationIdRef.current);
            notificationIdRef.current = null;
        }

        // Calculate elapsed time from timeLeft (BULLETPROOF — no refs needed)
        // safeMinutes=12, timer shows 9:00 remaining → elapsed = 12*60 - 540 = 180s = 3min
        const totalSeconds = safeMinutes * 60;
        const elapsedSeconds = totalSeconds - timeLeft;
        const elapsedMinutes = Math.max(1, Math.round(elapsedSeconds / 60));
        const duration = Math.min(elapsedMinutes, safeMinutes);

        // Score: (elapsed / safe) * 100
        // 3min / 12min = 25%
        const score = safeMinutes > 0
            ? Math.min(Math.round((duration / safeMinutes) * 100), 100)
            : 0;

        console.log(`[STOP] timeLeft=${timeLeft}s, safeMinutes=${safeMinutes}, elapsed=${elapsedSeconds}s (${elapsedMinutes}min), score=${score}`);

        // Save to Firestore (always — don't gate on startTimestampRef)
        if (auth.currentUser && duration >= 1) {
            try {
                const sessionIU = accumulatedIURef.current > 0
                    ? Math.round(accumulatedIURef.current)
                    : calculateSessionIU(duration, uvIndex, skinType);
                const sessionLocation = weatherData?.city || 'Unknown Location';

                const saved = await saveSessionToFirestore(auth.currentUser.uid, {
                    uvIndex: uvIndex || 0,
                    duration,
                    exposureTime: duration,
                    skinType,
                    isCloudy,
                    spfLevel,
                    exposureScore: score,
                    vitaminD: sessionIU,
                    location: sessionLocation,
                    date: new Date().toISOString(),
                });
                console.log(`[STOP] Firestore save ${saved ? 'OK' : 'FAILED'}, score=${score}, duration=${duration}`);
                await checkDailyScore();
            } catch (err) {
                console.error('[STOP] Save error:', err);
            }
        } else {
            console.log(`[STOP] SKIP: user=${!!auth.currentUser}, duration=${duration}`);
        }

        startTimestampRef.current = null;
        setEndTimestamp(null);
    };

    const resetTimer = async () => {
        setIsActive(false);
        setEndTimestamp(null);
        setHasStarted(false);
        setIsSessionComplete(false);
        accumulatedIURef.current = 0; // Reset IU accumulator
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

                {/* 5.1 Environment Toggles */}
                <View style={styles.togglesRow}>
                    <TouchableOpacity
                        style={[styles.toggleButton, isCloudy && styles.toggleButtonActive]}
                        onPress={() => setIsCloudy(!isCloudy)}
                        disabled={isActive}
                    >
                        <Text style={[styles.toggleButtonText, isCloudy && { color: '#FF6F00' }]}>☁️ Cloudy</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={[styles.toggleButton, spfLevel > 0 && styles.toggleButtonActive]}
                        onPress={() => setShowSpfModal(true)}
                        disabled={isActive}
                    >
                        <Text style={[styles.toggleButtonText, spfLevel > 0 && { color: '#FF6F00' }]}>
                            🧴 {spfLevel > 0 ? `SPF ${spfLevel === 100 ? '50+' : spfLevel}` : 'Sunscreen'}
                        </Text>
                    </TouchableOpacity>
                </View>

                {/* SPF Selection Modal (Standard Fancy Look) */}
                <Modal
                    visible={showSpfModal}
                    transparent
                    animationType="fade"
                    onRequestClose={() => setShowSpfModal(false)}
                >
                    <TouchableWithoutFeedback onPress={() => setShowSpfModal(false)}>
                        <View style={styles.spfModalOverlay}>
                            <TouchableWithoutFeedback onPress={() => { }}>
                                <View style={styles.spfModalContent}>
                                    <View style={styles.spfModalHeader}>
                                        <Text style={styles.spfModalTitle}>Select Sunscreen SPF</Text>
                                        <Text style={styles.spfModalSubtitle}>
                                            Choose your protection level to update safe exposure limits.
                                        </Text>
                                    </View>

                                    <View style={styles.spfOptionList}>
                                        {[
                                            { value: 0, label: 'No Sunscreen', desc: 'Standard exposure time' },
                                            { value: 15, label: 'SPF 15', effective: '~3.9x protection' },
                                            { value: 30, label: 'SPF 30', effective: '~5.5x protection' },
                                            { value: 50, label: 'SPF 50', effective: '~7.1x protection' },
                                            { value: 100, label: 'SPF 50+', effective: '~10x protection' },
                                        ].map((item, index) => {
                                            const isSelected = spfLevel === item.value;
                                            return (
                                                <TouchableOpacity
                                                    key={item.value}
                                                    style={[
                                                        styles.spfOptionRow,
                                                        isSelected && styles.spfOptionRowSelected,
                                                        index !== 4 && styles.spfOptionBorder // separator
                                                    ]}
                                                    onPress={async () => {
                                                        const newVal = item.value;
                                                        setSpfLevel(newVal);
                                                        if (newVal > 0 && !reapplyEndTimestamp) {
                                                            setReapplyEndTimestamp(Date.now() + 7200000);
                                                            setReapplyTimeLeft(7200);
                                                        } else if (newVal === 0) {
                                                            setReapplyEndTimestamp(null);
                                                            setReapplyTimeLeft(null);
                                                        }
                                                        setShowSpfModal(false);

                                                        // Persist Changes
                                                        const isSunscreenOn = newVal > 0;
                                                        await saveDefaultPreferences({ spfLevel: newVal, sunscreen: isSunscreenOn });
                                                        if (auth.currentUser) {
                                                            await savePreferences(auth.currentUser.uid, { spfLevel: newVal, sunscreen: isSunscreenOn });
                                                        }
                                                    }}
                                                >
                                                    <View style={styles.spfOptionTextContainer}>
                                                        <Text style={[styles.spfOptionLabel, isSelected && { color: colors.primary }]}>
                                                            {item.label}
                                                        </Text>
                                                        <Text style={styles.spfOptionDesc}>
                                                            {item.value === 0 ? item.desc : `Effective: ${item.effective}`}
                                                        </Text>
                                                    </View>

                                                    {/* Radio Button */}
                                                    <View style={[styles.radioButton, isSelected && styles.radioButtonSelected]}>
                                                        {isSelected && <View style={styles.radioButtonInner} />}
                                                    </View>
                                                </TouchableOpacity>
                                            );
                                        })}
                                    </View>

                                    <TouchableOpacity
                                        style={styles.spfCancelButton}
                                        onPress={() => setShowSpfModal(false)}
                                    >
                                        <Text style={styles.spfCancelText}>Cancel</Text>
                                    </TouchableOpacity>
                                </View>
                            </TouchableWithoutFeedback>
                        </View>
                    </TouchableWithoutFeedback>
                </Modal>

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

    // SPF Modal (Fancy Look)
    spfModalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.6)', // Darker dim for focus
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20,
    },
    spfModalContent: {
        backgroundColor: isDark ? '#1E1E1E' : '#FFFFFF',
        borderRadius: 24,
        padding: 24,
        width: '100%',
        maxWidth: 340,
        ...SHADOWS.large,
        elevation: 10,
    },
    spfModalHeader: {
        marginBottom: 20,
        alignItems: 'center',
    },
    spfModalTitle: {
        fontSize: 20,
        fontWeight: 'bold',
        color: colors.text,
        marginBottom: 8,
    },
    spfModalSubtitle: {
        fontSize: 13,
        color: colors.textSecondary,
        textAlign: 'center',
        lineHeight: 18,
    },
    spfOptionList: {
        backgroundColor: isDark ? '#2C2C2E' : '#F9F9F9',
        borderRadius: 16,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: isDark ? '#333' : '#F0F0F0',
    },
    spfOptionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 16,
        paddingHorizontal: 20,
        backgroundColor: 'transparent',
    },
    spfOptionRowSelected: {
        backgroundColor: isDark ? '#3A2E1E' : '#FFF8E1',
    },
    spfOptionBorder: {
        borderBottomWidth: 1,
        borderBottomColor: isDark ? '#333' : '#EEEEEE',
    },
    spfOptionTextContainer: {
        flex: 1,
    },
    spfOptionLabel: {
        fontSize: 16,
        fontWeight: '600',
        color: colors.text,
        marginBottom: 4,
    },
    spfOptionDesc: {
        fontSize: 12,
        color: colors.textSecondary,
    },
    radioButton: {
        width: 20,
        height: 20,
        borderRadius: 10,
        borderWidth: 2,
        borderColor: colors.textSecondary,
        alignItems: 'center',
        justifyContent: 'center',
        marginLeft: 16,
    },
    radioButtonSelected: {
        borderColor: colors.primary,
    },
    radioButtonInner: {
        width: 10,
        height: 10,
        borderRadius: 5,
        backgroundColor: colors.primary,
    },
    spfCancelButton: {
        marginTop: 20,
        alignItems: 'center',
        paddingVertical: 12,
    },
    spfCancelText: {
        fontSize: 16,
        fontWeight: '600',
        color: colors.primary,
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
