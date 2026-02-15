import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Cloud, MapPin, Sun, Thermometer, CloudRain } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { COLORS, TYPOGRAPHY, SPACING, BORDER_RADIUS, SHADOWS, GLASS, moderateScale } from '../constants/theme';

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
    }
});
