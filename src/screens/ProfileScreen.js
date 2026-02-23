import React, { useState, useCallback } from 'react';
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    Image,
    Alert,
    Modal,
    TextInput,
    TouchableWithoutFeedback,
    Keyboard,
    ActivityIndicator
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { FadeInDown, ZoomIn } from 'react-native-reanimated';
import { useFocusEffect } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { SPACING, TYPOGRAPHY, BORDER_RADIUS, SHADOWS, moderateScale, GRADIENTS, GLASS, COLORS } from '../constants/theme';
import {
    User, Mail, Shield, Sun, Camera, MoreVertical,
    ChevronRight, Activity, Clock,
    Lock, Info, MapPin, Edit3, Check, X, AlertTriangle, CheckCircle, BarChart2, Trash2 // Updated imports
} from 'lucide-react-native';
import { getUsername, updateUsername } from '../utils/auth';
import { getUserSettings, getManualUV, setManualUV } from '../utils/storage';
import { fetchUserData, saveUserToFirestore, getSessionStats, fetchSessions } from '../services/firestore';
import { uploadProfileImage } from '../services/storage';
import { auth } from '../config/firebase';
import MenuDrawer from '../components/MenuDrawer';
import StandardButton from '../components/common/StandardButton';

export default function ProfileScreen({ navigation }) {
    const { colors, isDark } = useTheme();
    const { signOut } = useAuth();
    const styles = React.useMemo(() => getStyles(colors, isDark), [colors, isDark]);

    // User Data
    const [username, setUsername] = useState('User');
    const [email, setEmail] = useState('user@example.com');
    const [profileImage, setProfileImageState] = useState(null);
    const [skinType, setSkinType] = useState(null);
    const [manualUV, setManualUVState] = useState(null);
    const [tempUVMode, setTempUVMode] = useState('gps'); // 'gps' | 'manual' for modal UI
    const [vitaminDLevel, setVitaminDLevel] = useState(null); // New State

    // Stats
    const [stats, setStats] = useState({
        totalSessions: 0,
        totalMinutes: 0,
        currentStreak: 0
    });

    // UI State
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const [isLoading, setIsLoading] = useState(false);

    // Modals
    const [isEditModalVisible, setIsEditModalVisible] = useState(false);
    const [isUVModalVisible, setIsUVModalVisible] = useState(false);
    const [isPhotoModalVisible, setIsPhotoModalVisible] = useState(false);
    const [isVitDModalVisible, setIsVitDModalVisible] = useState(false); // New
    const [newName, setNewName] = useState('');
    const [uvInputValue, setUVInputValue] = useState('');
    const [vitDInputValue, setVitDInputValue] = useState(''); // New
    const [pendingImage, setPendingImage] = useState(null); // Image selected but not yet uploaded
    const [pendingBase64, setPendingBase64] = useState(null); // Base64 data for upload
    const [isUploading, setIsUploading] = useState(false);
    const [isImagePreviewVisible, setIsImagePreviewVisible] = useState(false);

    useFocusEffect(
        useCallback(() => {
            loadData();
        }, [])
    );

    const loadData = async () => {
        try {
            setIsLoading(true);

            // Load local prefs
            const uv = await getManualUV();
            setManualUVState(uv);

            // Load User Data from Firestore if auth
            if (auth.currentUser) {
                const uid = auth.currentUser.uid;

                // 1. Profile Data from Firestore
                const userData = await fetchUserData(uid);
                if (userData) {
                    setUsername(userData.username || 'User');
                    setEmail(userData.email || auth.currentUser.email);
                    setSkinType(userData.skinType);
                    setVitaminDLevel(userData.vitaminDLevel || null);

                    // Use Firestore profile image if available
                    // Priority: profileImageUrl (New) -> profileImage (Legacy)
                    const remoteImage = userData.profileImageUrl || userData.profileImage;

                    if (remoteImage) {
                        console.log('[DEBUG] Loaded profile image from Firestore:', remoteImage);
                        setProfileImageState(remoteImage);
                    } else {
                        console.log('[DEBUG] No profile image found in Firestore.');
                    }
                } else {
                    // Fallback to Firebase Auth email
                    setEmail(auth.currentUser.email || 'user@example.com');
                }

                // 2. Stats Calculation from Firestore
                const sessionStats = await getSessionStats(uid);

                // 3. Calculate Today's Minutes (Client-side from fetchSessions for now)
                // ideally getSessionStats should return this, but let's do it here to be safe and quick
                const sessions = await fetchSessions(uid);
                const today = new Date();
                const todayString = today.toDateString(); // "Mon Jan 01 2024"

                const todayMins = sessions.reduce((sum, s) => {
                    const sDate = new Date(s.date).toDateString();
                    if (sDate === todayString) {
                        return sum + (s.duration || s.exposureTime || 0);
                    }
                    return sum;
                }, 0);

                setStats({
                    ...sessionStats,
                    todayMinutes: todayMins
                });

            } else {
                // Fallback to local
                const localUser = await getUsername();
                if (localUser) setUsername(localUser);
            }
        } catch (error) {
            console.error('Error loading profile:', error);
        } finally {
            setIsLoading(false);
        }
    };

    const handleUpdateName = async () => {
        if (!newName.trim() || newName.length < 2) {
            Alert.alert('Invalid Name', 'Name must be at least 2 characters.');
            return;
        }

        try {
            const trimmed = newName.trim();
            // Local update
            await updateUsername(trimmed);

            // Firestore update
            if (auth.currentUser) {
                await saveUserToFirestore(auth.currentUser.uid, { username: trimmed });
            }

            setUsername(trimmed);
            setIsEditModalVisible(false);
            Alert.alert('Success', 'Profile updated.');
        } catch (error) {
            Alert.alert('Error', 'Failed to update profile.');
        }
    };
    // ==========================================
    // PHOTO UPLOAD FLOW
    // ==========================================

    /**
     * Step 1: Pick image from gallery
     * Shows confirmation modal with preview
     */
    const pickImage = async () => {
        try {
            const result = await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ImagePicker.MediaTypeOptions.Images,
                allowsEditing: false, // Crop is OPTIONAL
                aspect: [1, 1],
                quality: 0.7,
                base64: true, // Request Base64 data for robust upload
            });

            if (!result.canceled && result.assets && result.assets[0]) {
                // Store pending image URI for preview and Base64 for upload
                setPendingImage(result.assets[0].uri);
                setPendingBase64(result.assets[0].base64);
                setIsPhotoModalVisible(true);
            }
        } catch (error) {
            console.error('Image picker error:', error);
            Alert.alert('Error', 'Failed to open image picker.');
        }
    };

    /**
     * Step 2a: Confirm and save image locally
     */
    const confirmUpload = async () => {
        if (!pendingImage) return;

        try {
            setIsUploading(true);

            // Generate a persistent local path
            const filename = pendingImage.split('/').pop();
            const newPath = FileSystem.documentDirectory + filename;

            // Copy image to document directory (persistent)
            await FileSystem.copyAsync({
                from: pendingImage,
                to: newPath
            });

            console.log('Saved locally to:', newPath);

            if (auth.currentUser) {
                const uid = auth.currentUser.uid;

                // Update Firestore with the LOCAL URI (only valid on this device)
                // This satisfies "local storage" request while keeping the user model consistent
                await saveUserToFirestore(uid, { profileImageUrl: newPath });

                // Update local state immediately
                setProfileImageState(newPath);

                Alert.alert('Success', 'Profile photo updated locally!');
            } else {
                // For meaningful local-only usage
                setProfileImageState(newPath);
                Alert.alert('Success', 'Profile photo updated (Local Only)!');
            }

            setIsPhotoModalVisible(false);
            setPendingImage(null);
            setPendingBase64(null);
        } catch (error) {
            console.error('Local save error:', error);
            Alert.alert('Error', 'Failed to save photo locally.');
            setIsPhotoModalVisible(false);
            setPendingImage(null);
            setPendingBase64(null);
        } finally {
            setIsUploading(false);
        }
    };

    /**
     * Step 2b: Cancel and discard selected image
     */
    const cancelUpload = () => {
        setPendingImage(null);
        setPendingBase64(null);
        setIsPhotoModalVisible(false);
    };

    // UV Preference handlers
    const handleUseGPS = async () => {
        try {
            await setManualUV(null); // Clear manual UV
            setManualUVState(null);
            setIsUVModalVisible(false);
            Alert.alert('Success', 'UV data will now be fetched automatically via GPS.');
        } catch (error) {
            Alert.alert('Error', 'Failed to update UV preference.');
        }
    };

    const handleSaveManualUV = async () => {
        const uvValue = parseFloat(uvInputValue);
        if (isNaN(uvValue) || uvValue < 0 || uvValue > 15) {
            Alert.alert('Invalid Input', 'Please enter a valid UV index between 0 and 15.');
            return;
        }
        try {
            await setManualUV(uvValue);
            setManualUVState(uvValue);
            setIsUVModalVisible(false);
            setUVInputValue('');
            Alert.alert('Success', `UV Index set to ${uvValue}`);
        } catch (error) {
            Alert.alert('Error', 'Failed to save UV value.');
        }
    };

    const handleSaveVitaminD = async () => {
        const val = parseFloat(vitDInputValue);
        if (isNaN(val) || val < 0) {
            Alert.alert("Invalid Input", "Please enter a valid number");
            return;
        }

        try {
            if (auth.currentUser) {
                await saveUserToFirestore(auth.currentUser.uid, {
                    vitaminDLevel: val,
                    vitaminDLastCheck: new Date().toISOString()
                });
                setVitaminDLevel(val);
                setIsVitDModalVisible(false);
                setVitDInputValue('');
                Alert.alert("Success", "Vitamin D level updated.");
            }
        } catch (e) {
            Alert.alert("Error", "Failed to update profile");
        }
    };

    const handleRemoveVitaminD = () => {
        Alert.alert(
            "Remove Vitamin D Level",
            "Are you sure you want to remove your saved Vitamin D level?",
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Remove',
                    style: 'destructive',
                    onPress: async () => {
                        try {
                            if (auth.currentUser) {
                                await saveUserToFirestore(auth.currentUser.uid, {
                                    vitaminDLevel: null,
                                    vitaminDLastCheck: null
                                });
                                setVitaminDLevel(null);
                                setIsVitDModalVisible(false);
                                setVitDInputValue('');
                                Alert.alert("Removed", "Vitamin D level has been cleared.");
                            }
                        } catch (e) {
                            Alert.alert("Error", "Failed to remove Vitamin D level");
                        }
                    }
                }
            ]
        );
    };

    const getVitDStatus = (val) => {
        if (!val) return null;
        const num = parseFloat(val);
        if (isNaN(num)) return null;
        if (num < 20) return { label: 'Deficient', color: '#F44336', icon: AlertTriangle };
        if (num < 30) return { label: 'Insufficient', color: '#FF9800', icon: Info };
        if (num <= 100) return { label: 'Sufficient', color: '#4CAF50', icon: CheckCircle };
        return { label: 'Toxicity Risk', color: '#F44336', icon: AlertTriangle };
    };

    const vitDStatus = getVitDStatus(vitDInputValue);
    const VitDIcon = vitDStatus?.icon;

    const StatItem = ({ label, value, icon: Icon, color }) => (
        <View style={styles.statItem}>
            <View style={[styles.statIconContainer, { backgroundColor: color + '20' }]}>
                <Icon size={20} color={color} />
            </View>
            <Text style={styles.statValue}>{value}</Text>
            <Text style={styles.statLabel}>{label}</Text>
        </View>
    );

    const ProfileAction = ({ icon: Icon, label, onPress, showArrow = true, value }) => (
        <TouchableOpacity style={styles.actionRow} onPress={onPress}>
            <View style={styles.actionLeft}>
                <View style={styles.actionIcon}>
                    <Icon size={20} color={colors.primary} />
                </View>
                <Text style={styles.actionLabel}>{label}</Text>
            </View>
            <View style={styles.actionRight}>
                {value && <Text style={styles.actionValue}>{value}</Text>}
                {showArrow && <ChevronRight size={18} color={colors.textSecondary} />}
            </View>
        </TouchableOpacity>
    );

    return (
        <SafeAreaView style={styles.container} edges={['top']}>
            <LinearGradient
                colors={isDark ? GRADIENTS.night : GRADIENTS.sunrise}
                style={StyleSheet.absoluteFillObject}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                opacity={0.1}
            />

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>

                {/* 1. COMPACT HEADER */}
                <View style={styles.header}>
                    <TouchableOpacity style={styles.menuBtn} onPress={() => setIsMenuOpen(true)}>
                        <MoreVertical size={24} color={colors.text} />
                    </TouchableOpacity>
                    <Text style={styles.headerTitle}>My Profile</Text>
                    <View style={{ width: 24 }} />
                </View>

                <Animated.View entering={FadeInDown.duration(500)} style={styles.profileSection}>

                    <View style={styles.avatarContainer}>
                        <TouchableOpacity onPress={() => setIsImagePreviewVisible(true)} activeOpacity={0.9}>
                            {profileImage ? (
                                <Image source={{ uri: profileImage }} style={styles.avatar} />
                            ) : (
                                <View style={[styles.avatar, { backgroundColor: colors.primary }]}>
                                    <Text style={{ fontSize: 32, color: '#FFF', fontWeight: 'bold' }}>
                                        {username.charAt(0).toUpperCase()}
                                    </Text>
                                </View>
                            )}
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={styles.editBadge}
                            onPress={pickImage}
                            activeOpacity={0.8}
                            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                        >
                            <Camera size={14} color="#FFF" />
                        </TouchableOpacity>
                    </View>

                    <View style={styles.userInfo}>
                        <Text style={styles.userName}>{username}</Text>
                        <Text style={styles.userEmail}>{email}</Text>

                        <TouchableOpacity
                            style={styles.editProfileBtn}
                            onPress={() => {
                                setNewName(username);
                                setIsEditModalVisible(true);
                            }}
                        >
                            <Text style={styles.editProfileText}>Edit Profile</Text>
                        </TouchableOpacity>
                    </View>
                </Animated.View>

                {/* 2. STATS CARD - SIGNIFICANT METRICS */}
                <Animated.View entering={ZoomIn.delay(200)} style={styles.card}>
                    <View style={styles.statsRow}>
                        <StatItem
                            label="Vit D Status"
                            value={stats.vitDStatus || 'Low'}
                            icon={Activity}
                            color={stats.vitDStatus === 'Optimal' ? '#4CAF50' : (stats.vitDStatus === 'Good' ? '#8BC34A' : '#EF5350')}
                        />
                        <View style={styles.dividerV} />
                        <StatItem
                            label="Perfect Days"
                            value={stats.perfectDays || 0}
                            icon={CheckCircle}
                            color="#FFA726" // Orange
                        />
                    </View>
                </Animated.View>

                {/* 3. MY SUN PROFILE */}
                <Text style={styles.sectionTitle}>My Sun Profile</Text>
                <Animated.View entering={FadeInDown.delay(300)} style={styles.card}>
                    <ProfileAction
                        icon={Shield}
                        label="Skin Type"
                        value={`Type ${skinType || '?'}`}
                        onPress={() => navigation.navigate('ChangeSkinType')}
                    />
                    <View style={styles.dividerH} />
                    <ProfileAction
                        icon={Sun}
                        label="UV Preference"
                        value={manualUV ? `Fixed: ${manualUV}` : 'Auto (GPS)'}
                        onPress={() => {
                            setTempUVMode(manualUV ? 'manual' : 'gps');
                            setUVInputValue(manualUV ? String(manualUV) : '');
                            setIsUVModalVisible(true);
                        }}
                    />
                    <View style={styles.dividerH} />
                    <ProfileAction
                        icon={Activity}
                        label="Vitamin D Level"
                        value={vitaminDLevel ? `${vitaminDLevel} ng/mL` : 'Not Set'}
                        onPress={() => { setVitDInputValue(vitaminDLevel ? String(vitaminDLevel) : ''); setIsVitDModalVisible(true); }}
                    />
                </Animated.View>

                {/* 4. ACTIONS */}
                <Text style={styles.sectionTitle}>General</Text>
                <Animated.View entering={FadeInDown.delay(400)} style={styles.card}>
                    <ProfileAction
                        icon={Info}
                        label="About Suntime"
                        onPress={() => Alert.alert('Suntime', 'Version 1.0.0\nHackathon 2026 Build')}
                    />

                </Animated.View>

            </ScrollView>

            <MenuDrawer
                isVisible={isMenuOpen}
                onClose={() => setIsMenuOpen(false)}
                navigation={navigation}
                username={username}
                profileImage={profileImage}
                email={email}
            />

            {/* Edit Name Modal */}
            <Modal visible={isEditModalVisible} transparent animationType="fade">
                <TouchableWithoutFeedback onPress={() => setIsEditModalVisible(false)}>
                    <View style={styles.modalOverlay}>
                        <TouchableWithoutFeedback>
                            <View style={styles.modalContent}>
                                <Text style={styles.modalTitle}>Edit Profile Name</Text>
                                <TextInput
                                    style={styles.input}
                                    value={newName}
                                    onChangeText={setNewName}
                                    placeholder="Enter your name"
                                    placeholderTextColor={colors.textSecondary}
                                />
                                <View style={styles.modalButtons}>
                                    <StandardButton title="Cancel" onPress={() => setIsEditModalVisible(false)} variant="ghost" style={{ flex: 1 }} />
                                    <View style={{ width: 10 }} />
                                    <StandardButton title="Save" onPress={handleUpdateName} style={{ flex: 1 }} />
                                </View>
                            </View>
                        </TouchableWithoutFeedback>
                    </View>
                </TouchableWithoutFeedback>
            </Modal>

            {/* UV Preference Modal */}
            <Modal visible={isUVModalVisible} transparent animationType="fade">
                <TouchableWithoutFeedback onPress={() => setIsUVModalVisible(false)}>
                    <View style={styles.modalOverlay}>
                        <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
                            <View style={[styles.modalContent, { maxWidth: 340 }]}>
                                <View style={styles.modalHeader}>
                                    <Text style={styles.modalTitle}>UV Data Source</Text>
                                    <Text style={styles.modalSubtitle}>
                                        How should we track local UV levels?
                                    </Text>
                                </View>

                                {/* Option 1: GPS (Auto) */}
                                <TouchableOpacity
                                    style={[styles.optionRow, tempUVMode === 'gps' && styles.optionRowSelected]}
                                    onPress={() => setTempUVMode('gps')}
                                >
                                    <View style={[styles.optionIcon, tempUVMode === 'gps' && { backgroundColor: colors.primary + '20' }]}>
                                        <MapPin size={22} color={tempUVMode === 'gps' ? colors.primary : colors.textSecondary} />
                                    </View>
                                    <View style={styles.optionText}>
                                        <Text style={[styles.optionTitle, tempUVMode === 'gps' && { color: colors.primary }]}>Use GPS Location</Text>
                                        <Text style={styles.optionDesc}>Automatic & Recommended</Text>
                                    </View>
                                    {tempUVMode === 'gps' && (
                                        <View style={styles.radioButtonSelected}>
                                            <View style={styles.radioButtonInner} />
                                        </View>
                                    )}
                                    {tempUVMode !== 'gps' && <View style={styles.radioButton} />}
                                </TouchableOpacity>

                                <View style={styles.divider} />

                                {/* Option 2: Manual */}
                                {/* Option 2: Manual */}
                                <TouchableOpacity
                                    style={[styles.optionRow, tempUVMode === 'manual' && styles.optionRowSelected, { alignItems: 'flex-start' }]}
                                    onPress={() => setTempUVMode('manual')}
                                    activeOpacity={0.9}
                                >
                                    <View style={[styles.optionIcon, tempUVMode === 'manual' && { backgroundColor: colors.primary + '20' }]}>
                                        <Edit3 size={22} color={tempUVMode === 'manual' ? colors.primary : colors.textSecondary} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: tempUVMode === 'manual' ? 12 : 0, minHeight: 40 }}>
                                            <View style={styles.optionText}>
                                                <Text style={[styles.optionTitle, tempUVMode === 'manual' && { color: colors.primary }]}>Manual Input</Text>
                                                <Text style={styles.optionDesc}>Set a fixed UV index (0-15)</Text>
                                            </View>
                                        </View>

                                        {/* Input Field (Visible if manual is selected) */}
                                        {tempUVMode === 'manual' && (
                                            <View style={styles.manualInputContainer}>
                                                <TextInput
                                                    style={styles.manualInput}
                                                    value={uvInputValue}
                                                    onChangeText={setUVInputValue}
                                                    placeholder="Enter UV (0-15)"
                                                    placeholderTextColor={colors.textSecondary}
                                                    keyboardType="numeric"
                                                    maxLength={4}
                                                />
                                            </View>
                                        )}
                                    </View>

                                    {/* Radio Button for Manual */}
                                    {tempUVMode === 'manual' && (
                                        <View style={[styles.radioButtonSelected, { marginTop: 10 }]}>
                                            <View style={styles.radioButtonInner} />
                                        </View>
                                    )}
                                    {tempUVMode !== 'manual' && <View style={[styles.radioButton, { marginTop: 10 }]} />}
                                </TouchableOpacity>

                                <StandardButton
                                    title="Save Preference"
                                    onPress={() => {
                                        if (tempUVMode === 'gps') {
                                            handleUseGPS();
                                        } else {
                                            handleSaveManualUV();
                                        }
                                    }}
                                    style={{ marginTop: 16 }}
                                />

                                <TouchableOpacity
                                    style={styles.cancelButton}
                                    onPress={() => setIsUVModalVisible(false)}
                                >
                                    <Text style={styles.cancelText}>Cancel</Text>
                                </TouchableOpacity>

                            </View>
                        </TouchableWithoutFeedback>
                    </View>
                </TouchableWithoutFeedback>
            </Modal>

            {/* Vitamin D Modal */}
            <Modal visible={isVitDModalVisible} transparent animationType="fade">
                <TouchableWithoutFeedback onPress={() => setIsVitDModalVisible(false)}>
                    <View style={styles.modalOverlay}>
                        <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
                            <View style={styles.modalContent}>
                                <Text style={styles.modalTitle}>Vitamin D Level</Text>
                                <Text style={[styles.modalSubtitle, { marginBottom: SPACING.lg }]}>
                                    Enter your latest blood test result (ng/mL)
                                </Text>

                                <View style={styles.uvOptionCard}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                        <View style={styles.uvOptionIcon}>
                                            <Activity size={24} color={colors.primary} />
                                        </View>
                                        <TextInput
                                            style={[styles.uvInput, { flex: 1, textAlign: 'left', paddingLeft: 16 }]}
                                            value={vitDInputValue}
                                            onChangeText={setVitDInputValue}
                                            placeholder="e.g. 30"
                                            placeholderTextColor={colors.textSecondary}
                                            keyboardType="numeric"
                                            maxLength={5}
                                        />
                                        <Text style={{ marginLeft: 12, color: colors.textSecondary, fontWeight: '600' }}>ng/mL</Text>
                                    </View>
                                </View>

                                {/* Badge Preview */}
                                {vitDInputValue ? (
                                    <View style={{ alignItems: 'center', marginBottom: SPACING.lg }}>
                                        <View style={{
                                            flexDirection: 'row',
                                            alignItems: 'center',
                                            backgroundColor: (getVitDStatus(vitDInputValue)?.color || colors.text) + '20',
                                            paddingHorizontal: 16,
                                            paddingVertical: 8,
                                            borderRadius: 20
                                        }}>
                                            <Info size={16} color={getVitDStatus(vitDInputValue)?.color} style={{ marginRight: 8 }} />
                                            <Text style={{ color: getVitDStatus(vitDInputValue)?.color, fontWeight: 'bold' }}>
                                                {getVitDStatus(vitDInputValue)?.label}
                                            </Text>
                                        </View>
                                    </View>
                                ) : null}

                                {vitaminDLevel != null && (
                                    <TouchableOpacity
                                        style={{
                                            flexDirection: 'row',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            backgroundColor: '#F4433620',
                                            paddingVertical: 10,
                                            paddingHorizontal: 16,
                                            borderRadius: 12,
                                            marginBottom: SPACING.md,
                                        }}
                                        onPress={handleRemoveVitaminD}
                                    >
                                        <Trash2 size={16} color="#F44336" style={{ marginRight: 8 }} />
                                        <Text style={{ color: '#F44336', fontWeight: '600' }}>Remove Saved Level</Text>
                                    </TouchableOpacity>
                                )}

                                <View style={styles.modalButtons}>
                                    <StandardButton
                                        title="Cancel"
                                        onPress={() => setIsVitDModalVisible(false)}
                                        variant="ghost"
                                        style={{ flex: 1 }}
                                    />
                                    <View style={{ width: 10 }} />
                                    <StandardButton
                                        title={vitaminDLevel != null ? "Update" : "Save"}
                                        onPress={handleSaveVitaminD}
                                        style={{ flex: 1 }}
                                    />
                                </View>
                            </View>
                        </TouchableWithoutFeedback>
                    </View>
                </TouchableWithoutFeedback>
            </Modal>

            {/* Photo Upload Confirmation Modal */}
            <Modal visible={isPhotoModalVisible} transparent animationType="fade">
                <View style={styles.modalOverlay}>
                    <View style={styles.photoModalContent}>
                        <Text style={styles.modalTitle}>Update Profile Photo</Text>

                        {/* Image Preview */}
                        {pendingImage && (
                            <View style={styles.photoPreviewContainer}>
                                <Image
                                    source={{ uri: pendingImage }}
                                    style={styles.photoPreview}
                                />
                            </View>
                        )}

                        <Text style={styles.photoHint}>
                            This photo will be visible on your profile
                        </Text>

                        {/* Action Buttons */}
                        <View style={styles.photoModalButtons}>
                            <TouchableOpacity
                                style={styles.cancelPhotoBtn}
                                onPress={cancelUpload}
                                disabled={isUploading}
                            >
                                <X size={20} color={colors.textSecondary} />
                                <Text style={styles.cancelPhotoText}>Cancel</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                                style={[styles.confirmPhotoBtn, isUploading && { opacity: 0.6 }]}
                                onPress={confirmUpload}
                                disabled={isUploading}
                            >
                                {isUploading ? (
                                    <ActivityIndicator size="small" color="#FFF" />
                                ) : (
                                    <>
                                        <Check size={20} color="#FFF" />
                                        <Text style={styles.confirmPhotoText}>Done</Text>
                                    </>
                                )}
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>
            </Modal>

            {/* Full Screen Image Preview Modal */}
            <Modal visible={isImagePreviewVisible} transparent={true} animationType="fade">
                <View style={[styles.modalOverlay, { backgroundColor: 'rgba(0,0,0,0.9)' }]}>
                    <TouchableOpacity
                        style={{ position: 'absolute', top: 50, right: 20, zIndex: 10, padding: 10 }}
                        onPress={() => setIsImagePreviewVisible(false)}
                    >
                        <X size={30} color="#FFF" />
                    </TouchableOpacity>

                    <View style={{ width: '100%', height: '80%', justifyContent: 'center', alignItems: 'center' }}>
                        {profileImage ? (
                            <Image
                                source={{ uri: profileImage }}
                                style={{ width: '100%', height: '100%', resizeMode: 'contain' }}
                            />
                        ) : (
                            <View style={{
                                width: 200,
                                height: 200,
                                borderRadius: 100,
                                backgroundColor: colors.primary,
                                justifyContent: 'center',
                                alignItems: 'center'
                            }}>
                                <Text style={{ fontSize: 80, color: '#FFF', fontWeight: 'bold' }}>
                                    {username.charAt(0).toUpperCase()}
                                </Text>
                            </View>
                        )}
                    </View>
                </View>
            </Modal>
        </SafeAreaView>
    );
}

const getStyles = (colors, isDark) => StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.background,
    },
    content: {
        padding: SPACING.md,
        paddingBottom: 100,
    },
    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: SPACING.lg,
    },
    headerTitle: {
        ...TYPOGRAPHY.heading,
        color: colors.text,
        fontSize: moderateScale(18),
    },
    menuBtn: {
        padding: 4,
    },

    // Profile Section
    profileSection: {
        alignItems: 'center',
        marginBottom: SPACING.xl,
    },
    avatarContainer: {
        marginBottom: SPACING.md,
        position: 'relative',
        ...SHADOWS.medium,
    },
    avatar: {
        width: moderateScale(80),
        height: moderateScale(80),
        borderRadius: moderateScale(40),
        justifyContent: 'center',
        alignItems: 'center',
    },
    editBadge: {
        position: 'absolute',
        bottom: 0,
        right: 0,
        backgroundColor: colors.primary,
        width: 24,
        height: 24,
        borderRadius: 12,
        justifyContent: 'center',
        alignItems: 'center',
        borderWidth: 2,
        borderColor: colors.background,
    },
    userInfo: {
        alignItems: 'center',
    },
    userName: {
        ...TYPOGRAPHY.heading,
        color: colors.text,
        fontSize: moderateScale(22),
        marginBottom: 2,
    },
    userEmail: {
        ...TYPOGRAPHY.caption,
        color: colors.textSecondary,
        marginBottom: SPACING.sm,
    },
    editProfileBtn: {
        backgroundColor: colors.primary + '15',
        paddingHorizontal: SPACING.md,
        paddingVertical: 6,
        borderRadius: BORDER_RADIUS.full,
    },
    editProfileText: {
        fontSize: moderateScale(12),
        fontWeight: '600',
        color: colors.primary,
    },

    // Card Styles
    card: {
        backgroundColor: colors.cardBackground,
        borderRadius: BORDER_RADIUS.lg,
        padding: SPACING.md,
        marginBottom: SPACING.lg,
        ...SHADOWS.small,
        borderWidth: 1,
        borderColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.02)',
    },
    statsRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    statItem: {
        flex: 1,
        alignItems: 'center',
    },
    statIconContainer: {
        width: 36,
        height: 36,
        borderRadius: 18,
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 6,
    },
    statValue: {
        ...TYPOGRAPHY.heading,
        fontSize: moderateScale(18),
        color: colors.text,
    },
    statLabel: {
        fontSize: moderateScale(11),
        color: colors.textSecondary,
        textTransform: 'uppercase',
        letterSpacing: 0.5,
    },
    dividerV: {
        width: 1,
        height: '70%',
        backgroundColor: colors.border,
    },
    dividerH: {
        height: 1,
        width: '100%',
        backgroundColor: colors.border,
        marginVertical: SPACING.sm,
    },

    // Action Styles
    sectionTitle: {
        ...TYPOGRAPHY.caption,
        color: colors.textSecondary,
        textTransform: 'uppercase',
        letterSpacing: 1,
        marginBottom: SPACING.xs,
        marginLeft: SPACING.xs,
        fontWeight: '700',
    },
    actionRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: SPACING.xs + 2,
    },
    actionLeft: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    actionIcon: {
        width: 32,
        alignItems: 'flex-start',
    },
    actionLabel: {
        ...TYPOGRAPHY.body,
        fontWeight: '500',
        color: colors.text,
    },
    actionRight: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    actionValue: {
        ...TYPOGRAPHY.caption,
        color: colors.textSecondary,
        marginRight: 6,
    },

    // Modal
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.5)',
        justifyContent: 'center',
        alignItems: 'center',
        padding: SPACING.lg,
    },
    modalContent: {
        backgroundColor: colors.cardBackground,
        padding: SPACING.lg,
        borderRadius: BORDER_RADIUS.xl,
        ...SHADOWS.medium,
        width: '90%',
        maxWidth: 340,
    },
    modalTitle: {
        ...TYPOGRAPHY.heading,
        fontSize: moderateScale(18),
        marginBottom: SPACING.md,
        color: colors.text,
        textAlign: 'center',
    },
    input: {
        backgroundColor: colors.background,
        padding: SPACING.md,
        borderRadius: BORDER_RADIUS.md,
        color: colors.text,
        borderWidth: 1,
        borderColor: colors.border,
        marginBottom: SPACING.lg,
    },
    modalButtons: {
        flexDirection: 'row',
    },
    modalSubtitle: {
        ...TYPOGRAPHY.body,
        color: colors.textSecondary,
        textAlign: 'center',
    },
    // UV Modal Styles
    uvOptionCard: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: SPACING.md,
        backgroundColor: colors.background,
        borderRadius: BORDER_RADIUS.lg,
        borderWidth: 1,
        borderColor: colors.border,
        marginBottom: 0,
    },
    uvOptionCardActive: {
        borderColor: colors.primary,
        backgroundColor: colors.primary + '10',
    },
    // Premium Option Row Styles
    optionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 16,
        paddingHorizontal: 16,
        borderRadius: 16,
        marginVertical: 4,
        backgroundColor: colors.cardBackground,
        borderWidth: 1,
        borderColor: 'transparent',
    },
    optionRowSelected: {
        backgroundColor: colors.primary + '08', // Very subtle tint
        borderColor: colors.primary + '30',
    },
    optionIcon: {
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: colors.background,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 12,
    },
    optionText: {
        flex: 1,
        justifyContent: 'center',
    },
    optionTitle: {
        fontSize: 16,
        fontWeight: '600',
        color: colors.text,
        marginBottom: 2,
    },
    optionDesc: {
        fontSize: 12,
        color: colors.textSecondary,
    },
    radioButton: {
        width: 20,
        height: 20,
        borderRadius: 10,
        borderWidth: 2,
        borderColor: colors.textSecondary,
        marginLeft: 12,
    },
    radioButtonSelected: {
        width: 20,
        height: 20,
        borderRadius: 10,
        borderWidth: 2,
        borderColor: colors.primary,
        marginLeft: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    radioButtonInner: {
        width: 10,
        height: 10,
        borderRadius: 5,
        backgroundColor: colors.primary,
    },
    manualInputContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 8,
        gap: 8,
    },
    manualInput: {
        flex: 1,
        height: 40,
        backgroundColor: colors.background,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.border,
        paddingHorizontal: 12,
        color: colors.text,
        fontSize: 14,
    },
    setBtn: {
        backgroundColor: colors.primary,
        paddingHorizontal: 16,
        height: 40,
        borderRadius: 8,
        justifyContent: 'center',
        alignItems: 'center',
    },
    setBtnText: {
        color: '#FFF',
        fontWeight: '600',
        fontSize: 14,
    },
    cancelButton: {
        marginTop: 16,
        alignItems: 'center',
        paddingVertical: 12,
    },
    cancelText: {
        fontSize: 16,
        fontWeight: '600',
        color: colors.primary,
    },
    modalHeader: {
        marginBottom: 16,
        alignItems: 'center',
    },
    divider: {
        height: 1,
        backgroundColor: colors.border,
        marginVertical: 4,
        opacity: 0.5,
    },
    // Photo Upload Modal Styles
    photoModalContent: {
        backgroundColor: colors.cardBackground,
        padding: SPACING.lg,
        borderRadius: BORDER_RADIUS.xl,
        alignItems: 'center',
        ...SHADOWS.large,
        maxWidth: 340,
        width: '90%',
    },
    photoPreviewContainer: {
        marginVertical: SPACING.lg,
        borderRadius: 100,
        overflow: 'hidden',
        ...SHADOWS.medium,
    },
    photoPreview: {
        width: 180,
        height: 180,
        borderRadius: 90,
    },
    photoHint: {
        ...TYPOGRAPHY.caption,
        color: colors.textSecondary,
        textAlign: 'center',
        marginBottom: SPACING.lg,
    },
    photoModalButtons: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        width: '100%',
        gap: SPACING.md,
    },
    cancelPhotoBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        padding: SPACING.md,
        borderRadius: BORDER_RADIUS.lg,
        backgroundColor: colors.background,
        borderWidth: 1,
        borderColor: colors.border,
    },
    cancelPhotoText: {
        ...TYPOGRAPHY.body,
        color: colors.textSecondary,
        marginLeft: SPACING.xs,
        fontWeight: '600',
    },
    confirmPhotoBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        padding: SPACING.md,
        borderRadius: BORDER_RADIUS.lg,
        backgroundColor: colors.primary,
    },
    confirmPhotoText: {
        ...TYPOGRAPHY.body,
        color: '#FFF',
        marginLeft: SPACING.xs,
        fontWeight: '600',
    },
});
