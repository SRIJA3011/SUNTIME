import { storage } from '../config/firebase';
import { ref, uploadString, getDownloadURL } from 'firebase/storage';

/**
 * Upload profile image to Firebase Storage
 * Uses Base64 string for robust upload on Expo/Android
 * 
 * @param {string} uid - User ID
 * @param {string} base64Image - Base64 encoded image string
 * @returns {Promise<string|null>} Download URL of the uploaded image
 */
export const uploadProfileImage = async (uid, base64Image) => {
    try {
        if (!uid || !base64Image) return null;
        if (!storage) {
            console.error('Firebase Storage not initialized');
            return null;
        }

        console.log(`[Storage] Starting upload for user: ${uid}`);

        // 1. Create a reference
        const filename = `profileImages/${uid}/profile.jpg`;
        const storageRef = ref(storage, filename);

        // 2. Upload using uploadString (Base64)
        // Data URL format: "data:image/jpeg;base64,..."
        // If the base64 string doesn't have the prefix, we might need to add it or use 'base64' format.
        // ImagePicker with base64:true returns just the data.
        const result = await uploadString(storageRef, base64Image, 'base64');
        console.log('[Storage] Upload success:', result.metadata.fullPath);

        // 3. Get URL
        const downloadURL = await getDownloadURL(storageRef);
        console.log('[Storage] Download URL:', downloadURL);

        return downloadURL;

    } catch (error) {
        console.error('[Storage] Upload failed:', error);
        return null;
    }
};
