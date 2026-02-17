import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Cloud, MapPin, Sun, Thermometer, CloudRain } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { COLORS, TYPOGRAPHY, SPACING, BORDER_RADIUS, SHADOWS, GLASS, moderateScale } from '../constants/theme';

/**
 * Calculate Heat Index using simplified Steadman formula
 * Source: NWS Heat Index Chart
 */
const getHeatIndex = (tempC, humidity) => {
    if (tempC == null || humidity == null) return null;
    // Convert to Fahrenheit for NWS formula
    const T = (tempC * 9 / 5) + 32;
    const R = humidity;
    if (T < 80) return tempC; // No significant heat index below 80°F / 27°C

    let HI = -42.379 + 2.04901523 * T + 10.14333127 * R
        - 0.22475541 * T * R - 0.00683783 * T * T - 0.05481717 * R * R
        + 0.00122874 * T * T * R + 0.00085282 * T * R * R - 0.00000199 * T * T * R * R;

    // Convert back to Celsius
    return (HI - 32) * 5 / 9;
};

const getHeatWarning = (heatIndexC) => {
    if (heatIndexC == null || heatIndexC < 32) return null;
    if (heatIndexC >= 54) return { level: 'Extreme Danger', emoji: '🔴', color: '#D32F2F', bg: '#FFEBEE', bgDark: '#4A0000', msg: 'Heatstroke imminent. Stay indoors!' };
    if (heatIndexC >= 40) return { level: 'Danger', emoji: '🟠', color: '#E65100', bg: '#FFF3E0', bgDark: '#3E1800', msg: 'Heat cramps & exhaustion likely' };
    return { level: 'Caution', emoji: '🟡', color: '#F9A825', bg: '#FFFDE7', bgDark: '#332A00', msg: 'Fatigue possible with prolonged sun' };
};

export default function WeatherCard({ weatherData, loading }) {
    const { colors, isDark } = useTheme();
    const dynamicStyles = getStyles(colors, isDark);

    if (loading || !weatherData) {
        return (
            <View style={[dynamicStyles.container, { justifyContent: 'center', alignItems: 'center', height: 100 }]}>
                <Text style={dynamicStyles.loadingText}>Loading Weather...</Text>
            </View>
        );
    }

    const { city, temperature, condition, uvIndex, windSpeed, humidity, rainChance } = weatherData;
    const heatIndex = getHeatIndex(temperature, humidity);
    const heatWarning = getHeatWarning(heatIndex);

    return (
        <View style={dynamicStyles.container}>
            <View style={dynamicStyles.topRow}>
                {/* Location & Condition */}
                <View>
                    <View style={dynamicStyles.locationRow}>
                        <MapPin size={18} color={colors.primary} style={{ marginRight: 6 }} />
                        <Text style={dynamicStyles.city}>{city || 'Unknown Location'}</Text>
                    </View>
                    <Text style={dynamicStyles.condition}>{condition || 'Clear Sky'}</Text>
                </View>

                {/* Temperature */}
                <View style={dynamicStyles.tempContainer}>
                    <Text style={dynamicStyles.temperature}>{Math.round(temperature)}°</Text>
                </View>
            </View>

            {/* Extended Stats (Wind, Humidity, Rain) */}
            <View style={dynamicStyles.statsRow}>
                {/* Wind */}
                <View style={dynamicStyles.statItem}>
                    <View style={dynamicStyles.statValueContainer}>
                        <Cloud size={16} color={colors.textSecondary} />
                        <Text style={dynamicStyles.statText}>{windSpeed !== undefined ? `${Math.round(windSpeed)} km/h` : '--'}</Text>
                    </View>
                    <Text style={dynamicStyles.statLabel}>Wind</Text>
                </View>

                {/* Humidity */}
                <View style={dynamicStyles.statItem}>
                    <View style={dynamicStyles.statValueContainer}>
                        <Thermometer size={16} color={colors.textSecondary} />
                        <Text style={dynamicStyles.statText}>{humidity !== undefined ? `${Math.round(humidity)}%` : '--'}</Text>
                    </View>
                    <Text style={dynamicStyles.statLabel}>Humidity</Text>
                </View>

                {/* Rain Probability */}
                <View style={dynamicStyles.statItem}>
                    <View style={dynamicStyles.statValueContainer}>
                        <CloudRain size={16} color={colors.textSecondary} />
                        <Text style={dynamicStyles.statText}>{rainChance !== undefined ? `${rainChance}%` : '0%'}</Text>
                    </View>
                    <Text style={dynamicStyles.statLabel}>Rain</Text>
                </View>
            </View>

            {/* Heat + Humidity Warning */}
            {heatWarning && (
                <View style={[dynamicStyles.heatWarning, { backgroundColor: isDark ? heatWarning.bgDark : heatWarning.bg, borderColor: heatWarning.color + '44' }]}>
                    <Text style={{ fontSize: 14 }}>{heatWarning.emoji}</Text>
                    <View style={{ flex: 1, marginLeft: 8 }}>
                        <Text style={[dynamicStyles.heatWarningTitle, { color: heatWarning.color }]}>{heatWarning.level} — {Math.round(heatIndex)}°C feels like</Text>
                        <Text style={dynamicStyles.heatWarningMsg}>{heatWarning.msg}</Text>
                    </View>
                </View>
            )}
        </View>
    );
}

// Static styles removed, moved to getStyles


const getStyles = (colors, isDark) => StyleSheet.create({
    container: {
        backgroundColor: colors.cardBackground,
        borderRadius: BORDER_RADIUS.lg,
        padding: SPACING.md,
        marginHorizontal: SPACING.md,
        marginTop: SPACING.md,
        ...SHADOWS.small,
        borderWidth: 1,
        borderColor: colors.border,
        ...(isDark ? GLASS.dark : GLASS.default),
    },
    row: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    locationRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 2,
    },
    city: {
        ...TYPOGRAPHY.subheading,
        fontWeight: '700',
        color: colors.text,
    },
    condition: {
        ...TYPOGRAPHY.caption,
        color: colors.textSecondary,
        marginLeft: 20
    },
    tempContainer: {
        backgroundColor: colors.background,
        paddingHorizontal: SPACING.md,
        paddingVertical: SPACING.xs,
        borderRadius: BORDER_RADIUS.full,
    },
    temperature: {
        ...TYPOGRAPHY.heading,
        fontSize: moderateScale(24),
        color: colors.text,
    },
    loadingText: {
        ...TYPOGRAPHY.caption,
        color: colors.textSecondary,
    },
    statsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: 12, // More space from top section
        paddingTop: 12,
        borderTopWidth: 1,
        borderTopColor: colors.border,
    },
    statItem: {
        flex: 1, // Equal width
        alignItems: 'center',
        justifyContent: 'center',
    },
    statValueContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 4
    },
    statText: {
        ...TYPOGRAPHY.caption,
        fontWeight: '700',
        color: colors.text,
        marginLeft: 6
    },
    statLabel: {
        ...TYPOGRAPHY.small,
        color: colors.textSecondary,
        fontSize: 10
    },
    topRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 8
    },
    heatWarning: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 10,
        paddingVertical: 8,
        paddingHorizontal: 10,
        borderRadius: BORDER_RADIUS.md,
        borderWidth: 1,
    },
    heatWarningTitle: {
        fontSize: 12,
        fontWeight: '700',
    },
    heatWarningMsg: {
        fontSize: 10,
        color: colors.textSecondary,
        marginTop: 1,
    },
});
