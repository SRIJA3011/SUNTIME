
/**
 * Smart Recommendation Engine
 * Generates personalized advice and accessory recommendations based on UV Index, Skin Type, and Weather.
 */

export const getSmartRecommendation = (uvIndex, skinType, weatherCondition, temp) => {

    let recommendation = {
        title: "Safe Sun Advice",
        text: "",
        accessories: [], // icon names
        color: "#4CAF50"
    };

    // 1. UV Index Analysis
    if (uvIndex <= 2) {
        recommendation.title = "Low Risk";
        recommendation.text = "Minimal protection needed. Enjoy the sun safely.";
        recommendation.color = "#4CAF50";
        recommendation.accessories = ["Enjoy"];
    } else if (uvIndex <= 5) {
        recommendation.title = "Moderate Risk";
        recommendation.text = "Protection required. Seek shade during midday hours.";
        recommendation.color = "#FFC107";
        recommendation.accessories = ["Sunscreen", "Glasses", "Shirt"];
    } else if (uvIndex <= 7) {
        recommendation.title = "High Risk";
        recommendation.text = "Protection essential. Reduce time in the sun between 10am and 4pm.";
        recommendation.color = "#FF9800";
        recommendation.accessories = ["Sunscreen", "Glasses", "Hat", "Shirt"];
    } else if (uvIndex <= 10) {
        recommendation.title = "Very High Risk";
        recommendation.text = "Take extra precautions. Unprotected skin can burn quickly.";
        recommendation.color = "#F44336";
        recommendation.accessories = ["Sunscreen", "Glasses", "Hat", "Umbrella", "Shirt"];
    } else {
        recommendation.title = "Extreme Risk";
        recommendation.text = "Take all precautions. Avoid sun exposure if possible.";
        recommendation.color = "#6A1B9A";
        recommendation.accessories = ["Avoid", "Sunscreen", "Glasses", "Hat", "Umbrella", "Shirt"];
    }


    // 2. Personalize Text based on Skin Type 
    // (Assuming lower skin type = higher sensitivity)
    if (skinType <= 2 && uvIndex >= 3) {
        recommendation.text += " Your skin burns easily, so be extra careful!";
    }

    return recommendation;
};
