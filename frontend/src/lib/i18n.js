import { createContext, useContext, useState } from "react";

const D = {
  overview: ["Overview", "मुख्य पृष्ठ", "मुख्य पान"], my_farm: ["My Farm", "मेरा खेत", "माझे शेत"],
  insurance: ["Insurance & Claim Status", "बीमा और दावा", "विमा आणि दावा"], loan: ["Loan Status", "ऋण की स्थिति", "कर्जाची स्थिती"],
  crop_health: ["Crop Health", "फसल की सेहत", "पिकाचे आरोग्य"], notifications: ["Notifications", "संदेश", "संदेश"],
  farmer_portal: ["Farmer Portal", "किसान पोर्टल", "शेतकरी पोर्टल"], farmer: ["Farmer", "किसान", "शेतकरी"], logout: ["Logout", "बाहर निकलें", "बाहेर पडा"],
  namaste: ["Namaste", "नमस्ते", "नमस्कार"], farmer_id: ["Farmer ID", "किसान आईडी", "शेतकरी आयडी"],
  farms_registered: ["Registered farms", "दर्ज खेत", "नोंदलेली शेते"], insurance_status: ["Insurance", "बीमा", "विमा"],
  claim_status: ["Claim", "दावा", "दावा"], loan_status: ["Loan", "ऋण", "कर्ज"], crop_summary: ["Crop health", "फसल की सेहत", "पिकाचे आरोग्य"],
  important_msgs: ["Important messages", "ज़रूरी संदेश", "महत्त्वाचे संदेश"], ins_active: ["Your insurance is active", "आपका बीमा चालू है", "तुमचा विमा चालू आहे"],
  ins_none: ["No insurance policy found", "कोई बीमा नहीं मिला", "विमा सापडला नाही"], no_claim: ["No claim started", "कोई दावा नहीं", "कोणताही दावा नाही"],
  no_loan: ["You have not applied for a loan", "आपने ऋण के लिए आवेदन नहीं किया है", "तुम्ही कर्जासाठी अर्ज केलेला नाही"],
  c_Draft: ["Your claim is being prepared", "आपका दावा तैयार हो रहा है", "तुमचा दावा तयार होत आहे"],
  c_Submitted: ["Your claim is being checked", "आपके दावे की जांच हो रही है", "तुमच्या दाव्याची तपासणी होत आहे"],
  "c_Under Review": ["Your claim is being checked", "आपके दावे की जांच हो रही है", "तुमच्या दाव्याची तपासणी होत आहे"],
  "c_Additional Verification Required": ["An officer will check your farm", "अधिकारी आपके खेत की जांच करेंगे", "अधिकारी तुमच्या शेताची पाहणी करतील"],
  c_Approved: ["Your claim has been approved", "आपका दावा मंजूर हो गया है", "तुमचा दावा मंजूर झाला आहे"],
  c_Rejected: ["Your claim was not approved", "आपका दावा मंजूर नहीं हुआ", "तुमचा दावा मंजूर झाला नाही"],
  "c_Payment Initiated": ["Your payment is being processed", "आपका भुगतान प्रक्रिया में है", "तुमचे पेमेंट प्रक्रियेत आहे"],
  "c_Payment Completed": ["Your payment has been completed", "आपका भुगतान पूरा हो गया है", "तुमचे पेमेंट पूर्ण झाले आहे"],
  l_Submitted: ["Your loan application is received", "आपका ऋण आवेदन मिल गया है", "तुमचा कर्ज अर्ज मिळाला आहे"],
  "l_Under Review": ["Your loan application is being checked", "आपके ऋण आवेदन की जांच हो रही है", "तुमच्या कर्ज अर्जाची तपासणी होत आहे"],
  "l_Additional Verification Required": ["Bank needs more verification (pending)", "बैंक को और जांच चाहिए (बाकी)", "बँकेला अधिक तपासणी हवी आहे (बाकी)"],
  l_Approved: ["Your loan is approved - money will be released soon", "आपका ऋण मंजूर है - राशि जल्द जारी होगी", "तुमचे कर्ज मंजूर आहे - रक्कम लवकरच मिळेल"],
  l_Active: ["Your loan is active - money released", "आपका ऋण चालू है - राशि जारी हो गई", "तुमचे कर्ज चालू आहे - रक्कम मिळाली"],
  l_Rejected: ["Your loan was not approved", "आपका ऋण मंजूर नहीं हुआ", "तुमचे कर्ज मंजूर झाले नाही"],
  cond_good: ["Your crop currently appears healthy", "आपकी फसल अभी स्वस्थ दिख रही है", "तुमचे पीक सध्या निरोगी दिसत आहे"],
  cond_watch: ["Your farm may need attention", "आपके खेत पर ध्यान देने की ज़रूरत हो सकती है", "तुमच्या शेताकडे लक्ष देण्याची गरज असू शकते"],
  cond_bad: ["Your crop may be damaged - an officer may contact you", "आपकी फसल को नुकसान हो सकता है - अधिकारी संपर्क कर सकते हैं", "तुमच्या पिकाचे नुकसान झाले असू शकते - अधिकारी संपर्क करू शकतात"],
  cond_unknown: ["Not enough satellite pictures yet", "अभी पर्याप्त उपग्रह चित्र नहीं हैं", "अजून पुरेसे उपग्रह फोटो नाहीत"],
  w_healthy: ["Your crop currently appears healthy", "आपकी फसल अभी स्वस्थ दिख रही है", "तुमचे पीक सध्या निरोगी दिसत आहे"],
  w_attention: ["Your farm may require attention", "आपके खेत पर ध्यान देना ज़रूरी हो सकता है", "तुमच्या शेताकडे लक्ष देणे आवश्यक असू शकते"],
  w_no_data: ["Clouds blocked recent satellite pictures", "बादलों के कारण हाल के उपग्रह चित्र नहीं मिले", "ढगांमुळे अलीकडचे उपग्रह फोटो मिळाले नाहीत"],
  w_drought_possible: ["There may be a possibility of drought", "सूखे की संभावना हो सकती है", "दुष्काळाची शक्यता असू शकते"],
  w_drought_up: ["Drought risk has increased", "सूखे का खतरा बढ़ गया है", "दुष्काळाचा धोका वाढला आहे"],
  w_low_rain: ["Rainfall may be below normal", "बारिश सामान्य से कम हो सकती है", "पाऊस सामान्यपेक्षा कमी असू शकतो"],
  w_flood_possible: ["Too much water may be standing in fields", "खेत में ज़्यादा पानी भरा हो सकता है", "शेतात जास्त पाणी साचलेले असू शकते"],
  w_contact_officer: ["Please contact your local agricultural officer", "कृपया अपने कृषि अधिकारी से संपर्क करें", "कृपया तुमच्या कृषी अधिकाऱ्याशी संपर्क करा"],
  farm_id: ["Farm ID", "खेत आईडी", "शेत आयडी"], village: ["Village", "गांव", "गाव"], crop: ["Crop", "फसल", "पीक"], area: ["Farm area", "खेत का क्षेत्र", "शेताचे क्षेत्र"],
  location: ["Farm location", "खेत का स्थान", "शेताचे ठिकाण"], survey: ["Survey / Gat no.", "सर्वे / गट नंबर", "सर्व्हे / गट क्रमांक"],
  condition: ["Farm condition", "खेत की हालत", "शेताची स्थिती"], policy: ["Policy", "पॉलिसी", "पॉलिसी"], validity: ["Valid", "वैध", "वैध"],
  insured_crop: ["Insured crop", "बीमित फसल", "विमा उतरवलेले पीक"], insured_area: ["Insured area", "बीमित क्षेत्र", "विमा क्षेत्र"],
  sum_insured: ["Sum insured", "बीमा राशि", "विमा रक्कम"], payment: ["Payment", "भुगतान", "पेमेंट"], dates: ["Important dates", "ज़रूरी तारीखें", "महत्त्वाच्या तारखा"],
  claim_app: ["Claim application", "दावा आवेदन", "दावा अर्ज"], approved_amount: ["Approved amount", "मंजूर राशि", "मंजूर रक्कम"],
  requested: ["Requested amount", "मांगी गई राशि", "मागितलेली रक्कम"], applied_on: ["Applied on", "आवेदन तारीख", "अर्जाची तारीख"],
  emi: ["Monthly instalment", "मासिक किस्त", "मासिक हप्ता"], next_due: ["Next instalment date", "अगली किस्त की तारीख", "पुढील हप्त्याची तारीख"],
  outstanding: ["Amount still to repay", "बाकी राशि", "शिल्लक रक्कम"], paid: ["Instalments paid", "भरी गई किस्तें", "भरलेले हप्ते"],
  disbursement: ["Money released", "राशि जारी", "रक्कम जारी"], yes: ["Yes", "हाँ", "होय"], no: ["Not yet", "अभी नहीं", "अजून नाही"],
  drought: ["Drought possibility", "सूखे की संभावना", "दुष्काळाची शक्यता"], rain: ["Rainfall", "बारिश", "पाऊस"],
  rain_normal: ["Rainfall is near normal", "बारिश सामान्य के करीब है", "पाऊस सामान्याच्या जवळ आहे"],
  needs_attention: ["Does the farm need attention?", "क्या खेत पर ध्यान चाहिए?", "शेताकडे लक्ष देणे गरजेचे आहे का?"],
  alerts: ["Warnings", "चेतावनी", "इशारे"], low: ["Low", "कम", "कमी"], possible: ["Possible", "संभव", "शक्य"], likely: ["High", "ज़्यादा", "जास्त"],
  from_insurance: ["From insurance", "बीमा कंपनी से", "विमा कंपनीकडून"], from_bank: ["From bank", "बैंक से", "बँकेकडून"],
  from_government: ["From government", "सरकार से", "सरकारकडून"], voice: ["Voice call", "वॉइस कॉल", "व्हॉइस कॉल"], sms: ["SMS", "एसएमएस", "एसएमएस"],
  view_only: ["You can only read messages here", "यहाँ आप केवल संदेश पढ़ सकते हैं", "येथे तुम्ही फक्त संदेश वाचू शकता"],
  map_hint: ["Yellow line shows your farm boundary", "पीली रेखा आपके खेत की सीमा है", "पिवळी रेषा तुमच्या शेताची सीमा आहे"],
  no_msgs: ["No messages yet", "अभी कोई संदेश नहीं", "अजून संदेश नाहीत"], listen: ["Listen to voice message", "आवाज़ संदेश सुनें", "आवाज संदेश ऐका"],
  ins_period: ["Insurance period", "बीमा अवधि", "विमा कालावधी"], loan_product: ["Loan type", "ऋण प्रकार", "कर्ज प्रकार"],
};
const IDX = { en: 0, hi: 1, mr: 2 };
const CROPS = {
  Onion: ["Onion", "प्याज", "कांदा"], Grapes: ["Grapes", "अंगूर", "द्राक्षे"], Wheat: ["Wheat", "गेहूं", "गहू"], Tomato: ["Tomato", "टमाटर", "टोमॅटो"],
  "Gram (Chana)": ["Gram (Chana)", "चना", "हरभरा"], Rice: ["Rice", "धान", "भात"], Cotton: ["Cotton", "कपास", "कापूस"], Soybean: ["Soybean", "सोयाबीन", "सोयाबीन"], Sugarcane: ["Sugarcane", "गन्ना", "ऊस"], Pomegranate: ["Pomegranate", "अनार", "डाळिंब"], Maize: ["Maize", "मक्का", "मका"],
};

const LangCtx = createContext({ lang: "en", setLang: () => {}, t: (k) => k, crop: (c) => c });

export function LangProvider({ children }) {
  const [lang, setL] = useState(() => localStorage.getItem("cs_lang") || "hi");
  const setLang = (l) => { localStorage.setItem("cs_lang", l); setL(l); };
  const t = (k) => D[k]?.[IDX[lang]] ?? D[k]?.[0] ?? k;
  const crop = (c) => CROPS[c]?.[IDX[lang]] ?? c;
  return <LangCtx.Provider value={{ lang, setLang, t, crop }}>{children}</LangCtx.Provider>;
}

export const useLang = () => useContext(LangCtx);
