// Each pair is reviewed as one bilingual message. Persist the selected copy with the report.
const text = (en, hi) => ({ en, hi })
const lab = slug => 'https://medlineplus.gov/lab-tests/' + slug + '/'
const nutrients = name => 'https://ods.od.nih.gov/factsheets/' + name + '-Consumer/'
const sources = {
  limits: lab('how-to-understand-your-lab-results'),
  cbc: lab('complete-blood-count-cbc'),
  plateletIndices: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC6695059/',
  indices: lab('red-blood-cell-rbc-indices'),
  iron: nutrients('Iron'),
  lipids: lab('cholesterol-levels'),
  fats: 'https://medlineplus.gov/howtolowercholesterolwithdiet.html',
  glucose: lab('blood-glucose-test'),
  a1c: lab('hemoglobin-a1c-hba1c-test'),
  meals: 'https://www.cdc.gov/diabetes/healthy-eating/diabetes-meal-planning.html',
  liver: lab('liver-function-tests'),
  alt: lab('alt-blood-test'),
  kidney: lab('creatinine-test'),
  urea: lab('bun-blood-urea-nitrogen'),
  thyroid: 'https://medlineplus.gov/thyroidtests.html',
  thyroidTesting: 'https://www.thyroid.org/thyroid-function-tests/',
  b12: lab('vitamin-b-test'),
  d: lab('vitamin-d-test'),
  b12Food: nutrients('VitaminB12'),
  dFood: nutrients('VitaminD'),
}

const rules = {
  red: {
    markers: ['hemoglobin', 'rbc', 'hematocrit', 'mcv', 'mch', 'mchc', 'rdw', 'rdw_sd'],
    title: text('Red blood cells', 'लाल रक्त कोशिकाएँ'),
    lowHemoglobin: text('Hemoglobin carries oxygen. A low value may reduce the blood’s oxygen-carrying capacity. The CBC alone cannot confirm iron deficiency.', 'हीमोग्लोबिन ऑक्सीजन पहुँचाता है। इसका स्तर कम होने पर खून की ऑक्सीजन पहुँचाने की क्षमता घट सकती है। केवल सीबीसी से आयरन की कमी तय नहीं होती।'),
    meaning: text('These tests describe red cell numbers, size or hemoglobin content. A change alone cannot establish an iron deficiency.', 'ये जाँचें लाल कोशिकाओं की संख्या, आकार या हीमोग्लोबिन की जानकारी देती हैं। केवल बदलाव से आयरन की कमी की पुष्टि नहीं होती।'),
    simple: text('Several things can change red cell results. These numbers alone cannot confirm low iron.', 'लाल कोशिकाओं के नतीजे कई कारणों से बदल सकते हैं। केवल इनसे आयरन की कमी तय नहीं होती।'),
    discuss: text('How do the red cell counts and indices fit together? Would earlier CBC results help explain the change?', 'लाल कोशिकाओं की संख्या और उनके सूचकांक साथ में क्या बताते हैं? क्या पुराने सीबीसी नतीजों से मदद मिलेगी?'),
    refs: ['cbc', 'indices'],
  },
  white: {
    markers: ['wbc', 'neutrophils', 'lymphocytes', 'monocytes', 'eosinophils', 'basophils'],
    title: text('White blood cells', 'सफेद रक्त कोशिकाएँ'),
    meaning: text('The total count and the percentages of different white cells measure different things. A percentage alone cannot confirm infection.', 'कुल संख्या और अलग-अलग सफेद कोशिकाओं के प्रतिशत अलग जानकारी देते हैं। केवल प्रतिशत से संक्रमण तय नहीं होता।'),
    discuss: text('Do the absolute counts, recent illnesses or symptoms help explain this pattern?', 'क्या कोशिकाओं की वास्तविक संख्या, हाल की बीमारी या लक्षण इस बदलाव को समझने में मदद करते हैं?'),
    refs: ['cbc'],
  },
  platelets: {
    markers: ['platelets', 'mpv', 'pdw'],
    title: text('Platelets', 'प्लेटलेट्स'),
    meaning: text('Platelet count measures quantity. MPV and PDW describe size and variation in size.', 'प्लेटलेट काउंट संख्या बताता है। एमपीवी और पीडीडब्ल्यू आकार और उसमें अंतर बताते हैं।'),
    discuss: text('Does the platelet count agree with the size measures and any smear comments?', 'क्या प्लेटलेट की संख्या, आकार और स्मीयर की टिप्पणियाँ एक-दूसरे से मेल खाती हैं?'),
    refs: ['cbc', 'plateletIndices'],
  },
  lipids: {
    markers: ['cholesterol', 'ldl', 'hdl', 'triglycerides', 'vldl'],
    title: text('Blood fats', 'खून में वसा'),
    meaning: text('Different blood fats have different roles. A single result cannot measure overall heart risk.', 'खून में अलग-अलग वसा की भूमिकाएँ अलग हैं। किसी एक नतीजे से हृदय का कुल जोखिम तय नहीं होता।'),
    simple: text('One cholesterol or triglyceride result cannot tell you your full heart risk.', 'कोलेस्ट्रॉल या ट्राइग्लिसराइड का एक नतीजा हृदय का पूरा जोखिम नहीं बताता।'),
    discuss: text('How do LDL, HDL and triglycerides compare with my previous results and overall risk?', 'मेरे पुराने नतीजों और कुल जोखिम के संदर्भ में एलडीएल, एचडीएल और ट्राइग्लिसराइड क्या बताते हैं?'),
    refs: ['lipids'],
  },
  sugar: {
    markers: ['glucose', 'hba1c'],
    title: text('Blood sugar', 'रक्त शर्करा'),
    meaning: text('Glucose reflects the time of sampling. HbA1c estimates average blood sugar over roughly three months.', 'ग्लूकोज़ नमूना लेते समय की शर्करा बताता है। HbA1c लगभग तीन महीनों की औसत शर्करा का अनुमान देता है।'),
    simple: text('Glucose is a snapshot. HbA1c looks back over about three months.', 'ग्लूकोज़ उस समय का स्तर बताता है। HbA1c लगभग तीन महीनों का औसत बताता है।'),
    discuss: text('Does the timing of my last meal matter for this test? Should we compare it with a repeat result?', 'क्या इस जाँच के लिए आखिरी भोजन का समय मायने रखता है? क्या दोबारा जाँच से तुलना करनी चाहिए?'),
    refs: ['glucose', 'a1c'],
  },
  liver: {
    markers: ['alt', 'ast', 'alkaline_phosphatase', 'bilirubin', 'albumin', 'total_protein'],
    title: text('Liver panel', 'लिवर की जाँच'),
    meaning: text('These markers can change for several reasons. The pattern across the panel helps narrow down the cause.', 'ये सूचक कई कारणों से बदल सकते हैं। सभी नतीजों को साथ देखने से कारण समझने में मदद मिलती है।'),
    discuss: text('Which other liver tests and previous values should we review alongside this result?', 'इस नतीजे के साथ लिवर की कौन सी अन्य जाँचें और पुराने नतीजे देखने चाहिए?'),
    refs: ['liver'],
  },
  kidney: {
    markers: ['creatinine', 'urea'],
    title: text('Kidney markers', 'किडनी के सूचक'),
    meaning: text('These waste products can vary with hydration and other factors. A single value cannot establish kidney function.', 'इन अपशिष्ट पदार्थों का स्तर शरीर में पानी की मात्रा और अन्य कारणों से बदल सकता है। एक नतीजे से किडनी की कार्यक्षमता तय नहीं होती।'),
    simple: text('Fluid balance can affect these results. One number cannot tell how well the kidneys work.', 'पानी का संतुलन इन नतीजों पर असर डाल सकता है। एक संख्या से किडनी का कामकाज तय नहीं होता।'),
    discuss: text('How does this compare with my usual levels and estimated filtration rate (eGFR)?', 'यह मेरे पुराने स्तर और किडनी की अनुमानित फ़िल्टर करने की दर (eGFR) से कैसे मेल खाता है?'),
    refs: ['kidney', 'urea'],
  },
  thyroid: {
    markers: ['tsh', 'free_t4', 'free_t3', 't4', 't3'],
    title: text('Thyroid function', 'थायरॉइड की कार्यक्षमता'),
    meaning: text('TSH signals the thyroid to make hormones. T4 and T3 measure thyroid hormones themselves.', 'टीएसएच थायरॉइड को हार्मोन बनाने का संकेत देता है। टी4 और टी3 की जाँच इन हार्मोन का स्तर बताती है।'),
    discuss: text('How do TSH and free T4 fit together? If I use biotin, could it affect the test?', 'टीएसएच और फ्री टी4 को साथ में कैसे समझें? अगर मैं बायोटिन लेता या लेती हूँ, तो क्या इसका जाँच पर असर पड़ सकता है?'),
    refs: ['thyroid', 'thyroidTesting'],
  },
  vitamins: {
    markers: ['vitamin_b12', 'vitamin_d'],
    title: text('Vitamin levels', 'विटामिन के स्तर'),
    meaning: text('A blood level alone cannot distinguish food intake from absorption or other causes.', 'केवल खून के स्तर से यह तय नहीं होता कि कारण आहार, अवशोषण या कुछ और है।'),
    discuss: text('Could my usual foods or current supplements affect this result? Is confirmation needed?', 'क्या मेरे भोजन या मौजूदा सप्लीमेंट का इस पर असर हो सकता है? क्या पुष्टि के लिए फिर जाँच चाहिए?'),
    refs: [],
  },
}

const habits = {
  activity: text('Note any strenuous exercise before the blood draw. It can affect this reading.', 'खून का नमूना देने से पहले कड़ा व्यायाम किया था तो इसे नोट करें। इससे यह मान बदल सकता है।'),
  iron: text('Lentils, kidney beans and spinach are food sources of iron.', 'दालें, राजमा और पालक आयरन के स्रोत हैं।'),
  fats: text('Try replacing some butter or ghee with an unsaturated vegetable oil. Oats and beans add soluble fibre.', 'कुछ मक्खन या घी की जगह असंतृप्त वसा वाला वनस्पति तेल चुन सकते हैं। ओट्स और फलियों से घुलनशील फाइबर मिलता है।'),
  meals: text('For a balanced plate, try filling half with non-starchy vegetables and splitting the rest between protein and carbohydrate foods.', 'संतुलित थाली के लिए आधे हिस्से में कम स्टार्च वाली सब्ज़ियाँ और बाकी में बराबर हिस्सों में प्रोटीन और कार्बोहाइड्रेट वाले खाद्य पदार्थ रख सकते हैं।'),
  b12Food: text('Eggs, dairy and foods labelled as fortified with B12 are dietary sources of B12.', 'अंडे, दूध से बनी चीज़ें और बी12 मिलाए गए खाद्य पदार्थ विटामिन बी12 के स्रोत हैं।'),
  dFood: text('Check milk or plant drink labels for added vitamin D. Fortification varies by product.', 'दूध या पौधों से बने पेय के लेबल पर देखें कि विटामिन डी मिलाया गया है या नहीं। हर उत्पाद अलग होता है।'),
}
module.exports = { rules, habits, sources }
