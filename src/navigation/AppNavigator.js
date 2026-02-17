import React, { useState, useEffect } from 'react';
import { AppState, View, Text, StyleSheet, StatusBar } from 'react-native';
import { NavigationContainer, useNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { isAppLockEnabled, authenticateWithBiometric } from '../utils/auth';
import LoadingScreen from '../components/LoadingScreen';
import StandardButton from '../components/common/StandardButton';
import { Lock } from 'lucide-react-native';
import { COLORS, SPACING, TYPOGRAPHY } from '../constants/theme';

// Unified Auth Screen
import AuthScreen from '../screens/AuthScreen';

// Setup Wizard
import SetupStep1SkinType from '../setup/SetupStep1SkinType';
import SetupStep2Sunscreen from '../setup/SetupStep2Sunscreen';
import SetupStep3Location from '../setup/SetupStep3Location';
import SetupStep4VitaminD from '../setup/SetupStep4VitaminD';
import SetupStep5Disclaimer from '../setup/SetupStep5Disclaimer';

// Skin Scanner Screen
import SkinScannerScreen from '../screens/SkinScannerScreen';

// Main App
import TabNavigator from './TabNavigator';
import OnboardingScreen from '../screens/OnboardingScreen';
import HistoryScreen from '../screens/HistoryScreen';
import SettingsScreen from '../screens/SettingsScreen';

const Stack = createNativeStackNavigator();

export default function AppNavigator() {
    const { colors, isDark } = useTheme();
    const statusBarStyle = isDark ? 'light-content' : 'dark-content';
    const { user, initializing, isAuthenticated, userProfile, signOut } = useAuth();
    const [loading, setLoading] = useState(true);
    const [initialRoute, setInitialRoute] = useState('Auth');
    const [isLocked, setIsLocked] = useState(false);
    const navigationRef = useNavigationContainerRef();

    // App Lock Listener
    const lastBackgroundTime = React.useRef(Date.now());

    useEffect(() => {
        if (!initializing) {
            checkAppState();
        }

        // When user logs out (isAuthenticated becomes false), reset to Auth
        if (!initializing && !isAuthenticated && navigationRef.isReady()) {
            setInitialRoute('Auth');
            setIsLocked(false); // Unlock if logged out
            navigationRef.reset({
                index: 0,
                routes: [{ name: 'Auth' }],
            });
        }
    }, [initializing, isAuthenticated, userProfile]);

    useEffect(() => {
        const subscription = AppState.addEventListener('change', async (nextAppState) => {
            if (nextAppState === 'background' || nextAppState === 'inactive') {
                lastBackgroundTime.current = Date.now();
                // Optional: Instant lock on background? 
                // Usually allow short grace period in 'active' check below
            } else if (nextAppState === 'active') {
                const now = Date.now();
                const timeInBackground = now - lastBackgroundTime.current;

                // Grace period of 5 seconds
                if (timeInBackground < 5000) {
                    return;
                }

                if (isAuthenticated) {
                    const lockEnabled = await isAppLockEnabled();
                    if (lockEnabled) {
                        setIsLocked(true);
                        // Optional: Auto-trigger auth?
                        // authenticate();
                    }
                }
            }
        });

        return () => {
            subscription.remove();
        };
    }, [isAuthenticated]);

    const checkAppState = async () => {
        try {
            // Check Lock Status on App Launch
            const lockEnabled = await isAppLockEnabled();
            if (lockEnabled && isAuthenticated) {
                setIsLocked(true);
            }

            if (isAuthenticated && user) {
                const setupDone = userProfile?.setupCompleted === true;

                if (setupDone) {
                    setInitialRoute('MainTabs');
                } else {
                    setInitialRoute('SetupStep1');
                }
            } else {
                setInitialRoute('Auth');
            }
        } catch (error) {
            console.error('App state check error:', error);
            setInitialRoute('Auth');
        } finally {
            setLoading(false);
        }
    };

    const authenticate = async () => {
        const success = await authenticateWithBiometric();
        if (success) {
            setIsLocked(false);
        }
    };

    // Navigation Theme based on context
    const navTheme = {
        dark: isDark,
        colors: {
            primary: colors.primary,
            background: colors.background,
            card: colors.cardBackground,
            text: colors.text,
            border: colors.border,
            notification: colors.accent,
        },
    };

    if (loading || initializing) {
        return <LoadingScreen message="Starting Suntime..." />;
    }

    // LOCK SCREEN OVERLAY
    if (isLocked) {
        return (
            <View style={[styles.lockContainer, { backgroundColor: colors.background }]}>
                <View style={styles.lockContent}>
                    <View style={[styles.lockIconContainer, { backgroundColor: colors.cardBackground }]}>
                        <Lock size={64} color={colors.primary} />
                    </View>
                    <Text style={[styles.lockTitle, { color: colors.text }]}>Suntime is Locked</Text>
                    <Text style={[styles.lockSubtitle, { color: colors.textSecondary }]}>
                        Unlock to access your data
                    </Text>

                    <StandardButton
                        title="Unlock"
                        onPress={authenticate}
                        style={{ width: 200, marginBottom: SPACING.lg }}
                    />

                    <StandardButton
                        title="Logout"
                        onPress={() => { signOut(); setIsLocked(false); }}
                        variant="ghost"
                        style={{ width: 200 }}
                    />
                </View>
            </View>
        );
    }

    return (
        <View style={{ flex: 1, backgroundColor: colors.background }}>
            <StatusBar barStyle={statusBarStyle} backgroundColor={colors.background} />
            <NavigationContainer ref={navigationRef} theme={navTheme}>
                <Stack.Navigator
                    initialRouteName={initialRoute}
                    screenOptions={{
                        contentStyle: { backgroundColor: colors.background },
                        animation: 'slide_from_right',
                        headerShown: false,
                        headerStyle: { backgroundColor: colors.cardBackground },
                        headerTintColor: colors.text,
                        headerTitleStyle: { fontWeight: 'bold' },
                    }}
                >
                    {/* UNIFIED AUTH SCREEN - Login/Register tabs */}
                    <Stack.Screen
                        name="Auth"
                        component={AuthScreen}
                        options={{ gestureEnabled: false }}
                    />

                    {/* SETUP WIZARD */}
                    <Stack.Screen
                        name="SetupStep1"
                        component={SetupStep1SkinType}
                        options={{ gestureEnabled: false }}
                    />
                    <Stack.Screen
                        name="SetupStep2"
                        component={SetupStep2Sunscreen}
                    />
                    <Stack.Screen
                        name="SetupStep3"
                        component={SetupStep3Location}
                    />
                    <Stack.Screen
                        name="SetupStep4"
                        component={SetupStep4VitaminD}
                    />
                    <Stack.Screen
                        name="SetupStep5"
                        component={SetupStep5Disclaimer}
                        options={{ gestureEnabled: false }}
                    />

                    {/* SKIN SCANNER - Camera based skin detection */}
                    <Stack.Screen
                        name="SkinScanner"
                        component={SkinScannerScreen}
                        options={{
                            headerShown: true,
                            headerTitle: 'Scan Skin Type',
                            headerBackTitleVisible: false,
                        }}
                    />

                    {/* MAIN APP - Daily Dashboard */}
                    <Stack.Screen
                        name="MainTabs"
                        component={TabNavigator}
                    />

                    <Stack.Screen
                        name="History"
                        component={HistoryScreen}
                        options={{
                            headerShown: true,
                            headerTitle: 'History',
                            headerBackTitleVisible: false,
                        }}
                    />

                    <Stack.Screen
                        name="Settings"
                        component={SettingsScreen}
                        options={{
                            headerShown: true,
                            headerTitle: 'Settings',
                            headerBackTitleVisible: false,
                        }}
                    />

                    {/* Modal for changing skin type from Settings */}
                    <Stack.Screen
                        name="ChangeSkinType"
                        component={OnboardingScreen}
                        options={{
                            presentation: 'modal',
                            headerShown: true,
                            headerTitle: 'Change Skin Type',
                        }}
                    />
                </Stack.Navigator>
            </NavigationContainer>
        </View>
    );
}

const styles = StyleSheet.create({
    lockContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    lockContent: {
        alignItems: 'center',
        width: '100%',
        padding: SPACING.xl,
    },
    lockIconContainer: {
        width: 120,
        height: 120,
        borderRadius: 60,
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: SPACING.xl,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.1,
        shadowRadius: 10,
        elevation: 5,
    },
    lockTitle: {
        fontSize: 24,
        fontWeight: 'bold',
        marginBottom: SPACING.xs,
    },
    lockSubtitle: {
        fontSize: 16,
        marginBottom: SPACING.xxl,
    },
});
