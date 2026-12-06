import extra from './hindiMessages.js';
const base = {
  'Map': 'मानचित्र', 'Alerts': 'चेतावनियाँ', 'SOS': 'SOS', 'Routes': 'मार्ग', 'Profile': 'प्रोफ़ाइल',
  'Report incident': 'घटना की रिपोर्ट', 'Report Incident': 'घटना की रिपोर्ट', 'Close': 'बंद करें',
  'Emergency SOS': 'आपातकालीन SOS', 'Awaiting your confirmation': 'आपकी पुष्टि की प्रतीक्षा है',
  'Confirm emergency request': 'आपातकालीन अनुरोध की पुष्टि करें', 'Trusted contacts': 'विश्वसनीय संपर्क',
  'Confirm to request messages to your trusted contacts. GeoGuard does not contact emergency services.': 'विश्वसनीय संपर्कों को संदेश भेजने का अनुरोध करने के लिए पुष्टि करें। GeoGuard आपातकालीन सेवाओं को कॉल नहीं करता।',
  'Last known location is stale. Confirm only if this is still useful to your contacts.': 'पिछला स्थान पुराना है। पुष्टि तभी करें जब यह संपर्कों के लिए उपयोगी हो।',
  'Requests are never silently queued for later. Closing this panel does not cancel messages already accepted by the provider.': 'अनुरोध बाद में अपने आप नहीं भेजे जाते। पैनल बंद करने से सेवा द्वारा स्वीकार किए गए संदेश रद्द नहीं होते।',
  'No location available.': 'स्थान उपलब्ध नहीं है।', 'Location unavailable — choose a manual position': 'स्थान उपलब्ध नहीं — स्थान स्वयं चुनें',
  'Browser': 'ब्राउज़र', 'Manual': 'स्वयं चुना', 'fresh': 'हाल का', 'stale': 'पुराना', 'unknown': 'अज्ञात',
  'Backend reachable': 'सर्वर से संपर्क उपलब्ध', 'Checking connection': 'कनेक्शन की जाँच', 'Weak connection': 'कमज़ोर कनेक्शन',
  'Intermittent connection': 'कनेक्शन बार-बार टूट रहा है', 'Offline — no new server alerts': 'ऑफ़लाइन — नई सर्वर चेतावनियाँ उपलब्ध नहीं',
  'Backend unreachable': 'सर्वर से संपर्क नहीं हो रहा', 'No regional data downloaded': 'क्षेत्र की जानकारी डाउनलोड नहीं हुई',
  'What type of incident?': 'किस प्रकार की घटना है?', 'Incident Details': 'घटना का विवरण', 'Title *': 'शीर्षक *',
  'Description': 'विवरण', 'Severity': 'गंभीरता', 'Back': 'पीछे', 'Next': 'आगे', 'Submit Report': 'रिपोर्ट सहेजें',
  'Report saved on this device': 'रिपोर्ट इस डिवाइस पर सहेजी गई',
  'Pending synchronization. This is not a server acknowledgment. Review status in Offline & safety.': 'सर्वर से समन्वय बाकी है। सर्वर ने अभी स्वीकार नहीं किया है। ऑफ़लाइन और सुरक्षा में स्थिति देखें।',
  'Add Evidence & Submit': 'साक्ष्य जोड़ें और सहेजें', 'Address': 'पता', 'City': 'शहर',
  'Reports may be incomplete. No reports does not establish safety.': 'रिपोर्ट अधूरी हो सकती हैं। रिपोर्ट न होने से सुरक्षा की पुष्टि नहीं होती।',
  'No recent alerts on this device.': 'इस डिवाइस पर हाल की कोई चेतावनी नहीं है।',
  'Possible nearby hazard — location uncertain': 'आसपास खतरा संभव — स्थान अनिश्चित है', 'Nearby reported hazard': 'आसपास रिपोर्ट किया गया खतरा',
};
export const hindi = { ...base, ...extra };
export const translate = (locale, text) => locale === 'hi' ? hindi[text] || text : text;
