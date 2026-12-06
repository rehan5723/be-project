const user = {
  id: 'usr_001',
  name: 'Aarav Sharma',
  email: 'aarav@example.com',
  mobile: '+91 98765 43210',
  avatar: null,
  state: 'Maharashtra',
  district: 'Pune',
  dob: '1995-07-14',
  gender: 'Male',
  bloodGroup: 'O+',
  joinedAt: '2024-01-10T09:00:00Z',
}

const mockUsers = [
  user,
  {
    id: 'usr_pediatric_002',
    name: 'Ananya Deshmukh',
    email: 'parent.ananya@example.com',
    mobile: '+91 98111 22233',
    avatar: null,
    state: 'Maharashtra',
    district: 'Mumbai',
    dob: '2019-03-22',
    gender: 'Female',
    bloodGroup: 'A+',
    joinedAt: '2024-02-01T10:00:00Z',
  },
  {
    id: 'usr_senior_003',
    name: 'Dr. Ramachandran Iyer',
    email: 'ramachandran.iyer@example.com',
    mobile: '+91 97444 55566',
    avatar: null,
    state: 'Karnataka',
    district: 'Bengaluru',
    dob: '1952-11-05',
    gender: 'Male',
    bloodGroup: 'AB-',
    joinedAt: '2023-11-15T08:30:00Z',
  },
  {
    id: 'usr_incomplete_004',
    name: 'Pooja Verma',
    email: 'pooja.verma@example.com',
    mobile: '+91 91234 56789',
    avatar: null,
    state: null,
    district: null,
    dob: null,
    gender: null,
    bloodGroup: null,
    joinedAt: '2024-03-01T12:00:00Z',
  },
]

// 1. Moderate Urgency Baseline Report
const reportAnalysis = {
  id: 'rpt_001',
  type: 'medical_report',
  fileName: 'Blood_Report_Jan2024.pdf',
  analyzedAt: '2024-01-15T10:30:00Z',
  urgencyLevel: 'moderate',
  summary: { total: 3, normal: 1, attention: 1, highPriority: 1 },
  parameters: [
    { name: 'Hemoglobin', value: 13.5, unit: 'g/dL', refMin: 13, refMax: 17.5, status: 'normal' },
    { name: 'WBC Count', value: 9800, unit: '/uL', refMin: 4000, refMax: 11000, status: 'attention' },
    { name: 'Vitamin D', value: 14.2, unit: 'ng/mL', refMin: 30, refMax: 100, status: 'high' },
  ],
  explanation: { simple: 'Most reported values are within range. Vitamin D is below the reference range and WBC count may warrant monitoring.' },
  nextStep: 'Discuss the Vitamin D result with a qualified healthcare professional.',
  disclaimer: 'AI-assisted information is for informational purposes only and does not constitute medical advice.',
}

// 2. Critical Edge Case: Severe cardiac and metabolic markers
const reportCriticalAnalysis = {
  id: 'rpt_critical_001',
  type: 'medical_report',
  fileName: 'Emergency_Cardiac_Metabolic_Panel.pdf',
  analyzedAt: '2024-02-10T04:15:00Z',
  urgencyLevel: 'critical',
  summary: { total: 5, normal: 1, attention: 0, highPriority: 4 },
  parameters: [
    { name: 'Troponin I', value: 2.85, unit: 'ng/mL', refMin: 0.0, refMax: 0.04, status: 'critical' },
    { name: 'Fasting Blood Sugar', value: 345, unit: 'mg/dL', refMin: 70, refMax: 99, status: 'critical' },
    { name: 'Potassium (Serum)', value: 6.7, unit: 'mEq/L', refMin: 3.5, refMax: 5.0, status: 'critical' },
    { name: 'Hemoglobin', value: 6.1, unit: 'g/dL', refMin: 12.0, refMax: 16.0, status: 'critical' },
    { name: 'Sodium', value: 138, unit: 'mEq/L', refMin: 135, refMax: 145, status: 'normal' },
  ],
  explanation: {
    simple: 'CRITICAL ALERT: Markedly elevated cardiac Troponin I and dangerously high blood glucose and serum potassium detected alongside severe anemia.',
  },
  nextStep: 'IMMEDIATE EMERGENCY ACTION REQUIRED: Present to the nearest emergency department immediately.',
  disclaimer: 'AI-assisted information is for informational purposes only and does not constitute medical advice.',
}

// 3. Low Urgency Edge Case: Completely normal executive wellness panel
const reportCleanAnalysis = {
  id: 'rpt_clean_002',
  type: 'medical_report',
  fileName: 'Executive_Health_Checkup_AllNormal.pdf',
  analyzedAt: '2024-02-18T11:00:00Z',
  urgencyLevel: 'low',
  summary: { total: 6, normal: 6, attention: 0, highPriority: 0 },
  parameters: [
    { name: 'Hemoglobin', value: 14.8, unit: 'g/dL', refMin: 13.0, refMax: 17.5, status: 'normal' },
    { name: 'Fasting Blood Sugar', value: 88, unit: 'mg/dL', refMin: 70, refMax: 99, status: 'normal' },
    { name: 'Total Cholesterol', value: 165, unit: 'mg/dL', refMin: 100, refMax: 200, status: 'normal' },
    { name: 'Serum Creatinine', value: 0.9, unit: 'mg/dL', refMin: 0.7, refMax: 1.2, status: 'normal' },
    { name: 'Platelet Count', value: 240000, unit: '/uL', refMin: 150000, refMax: 450000, status: 'normal' },
    { name: 'TSH', value: 2.1, unit: 'mIU/L', refMin: 0.4, refMax: 4.0, status: 'normal' },
  ],
  explanation: { simple: 'All analyzed biomarker values fall within standard healthy reference ranges.' },
  nextStep: 'Maintain regular routine preventive wellness checkups annually.',
  disclaimer: 'AI-assisted information is for informational purposes only and does not constitute medical advice.',
}

// 4. Baseline Imaging: Normal chest X-Ray
const imagingAnalysis = {
  id: 'img_001',
  type: 'xray',
  fileName: 'Chest_XRay_Jan2024.jpg',
  analyzedAt: '2024-01-16T14:20:00Z',
  urgencyLevel: 'low',
  region: 'Chest',
  findings: [
    { label: 'Lung fields', finding: 'Appear clear bilaterally', confidence: 0.91 },
    { label: 'Heart size', finding: 'Within normal limits for view', confidence: 0.88 },
  ],
  summary: 'Preliminary AI-assisted review did not detect findings of high concern.',
  nextStep: 'A qualified radiologist should formally review this image.',
  disclaimer: 'AI-assisted information is for informational purposes only and does not constitute medical advice.',
}

// 5. High Urgency Imaging: Acute pneumothorax
const imagingCriticalAnalysis = {
  id: 'img_critical_002',
  type: 'xray',
  fileName: 'Chest_XRay_Acute_Pneumothorax.jpg',
  analyzedAt: '2024-02-20T16:45:00Z',
  urgencyLevel: 'high',
  region: 'Chest',
  findings: [
    { label: 'Right Pleural Space', finding: 'Visceral pleural line visualized with absent peripheral lung markings suggestive of pneumothorax', confidence: 0.89 },
    { label: 'Mediastinum', finding: 'Mild leftward tracheal deviation noted', confidence: 0.82 },
  ],
  summary: 'High-urgency observation: Signs consistent with right pneumothorax requiring urgent clinical assessment.',
  nextStep: 'Urgent in-person medical evaluation by a thoracic specialist or emergency physician is recommended.',
  disclaimer: 'AI-assisted information is for informational purposes only and does not constitute medical advice.',
}

// 6. Imaging Edge Case: Brain MRI
const imagingMriAnalysis = {
  id: 'img_mri_003',
  type: 'mri',
  fileName: 'Brain_MRI_Axial_T2.dcm',
  analyzedAt: '2024-02-22T09:30:00Z',
  urgencyLevel: 'moderate',
  region: 'Brain',
  findings: [
    { label: 'Cerebral Parenchyma', finding: 'Scattered punctate subcortical white matter hyperintensities, likely chronic microvascular changes', confidence: 0.87 },
    { label: 'Ventricular System', finding: 'Symmetric and proportionate to cerebral volume without hydrocephalus', confidence: 0.93 },
    { label: 'Mass Effect', finding: 'No acute intracranial hemorrhage or midline shift identified', confidence: 0.95 },
  ],
  summary: 'No acute intracranial pathology or midline shift. Age-appropriate non-specific microvascular foci observed.',
  nextStep: 'Correlate with clinical neurology examination and vascular risk factor management.',
  disclaimer: 'AI-assisted information is for informational purposes only and does not constitute medical advice.',
}

// 7. Dermatology Baseline: Contact dermatitis
const dermatologyAnalysis = {
  id: 'derm_001',
  type: 'dermatology',
  method: 'image',
  fileName: 'Skin_Image.jpg',
  analyzedAt: '2024-01-17T09:10:00Z',
  urgencyLevel: 'moderate',
  possibleConditions: [
    { name: 'Contact Dermatitis', confidence: 0.72, matchingSymptoms: ['Redness', 'Itching'], description: 'Skin inflammation that can occur after contact with an irritant.' },
    { name: 'Atopic Eczema', confidence: 0.58, matchingSymptoms: ['Itching', 'Dry skin'], description: 'A condition that can make skin red, dry and itchy.' },
  ],
  generalPrecautions: ['Avoid scratching the affected area', 'Keep skin moisturised', 'Avoid known irritants'],
  nextStep: 'Seek professional evaluation if symptoms spread or do not improve.',
  disclaimer: 'AI-assisted information is for informational purposes only and does not constitute medical advice.',
}

// 8. High Urgency Dermatology: Suspicious pigmented lesion (Melanoma risk)
const dermatologyMelanomaAnalysis = {
  id: 'derm_melanoma_002',
  type: 'dermatology',
  method: 'image',
  fileName: 'Suspicious_Pigmented_Lesion.jpg',
  analyzedAt: '2024-02-25T13:40:00Z',
  urgencyLevel: 'high',
  possibleConditions: [
    { name: 'Suspicious Melanocytic Lesion / Melanoma Rule-out', confidence: 0.84, matchingSymptoms: ['Asymmetry', 'Border irregularity', 'Color variation (>2 colors)', 'Recent change in diameter'], description: 'Lesion exhibiting atypical dermatoscopic features matching ABCDE criteria.' },
    { name: 'Dysplastic Nevus', confidence: 0.65, matchingSymptoms: ['Atypical border', 'Hyperpigmentation'], description: 'Atypical mole requiring histological distinction.' },
  ],
  generalPrecautions: ['Do not scratch, rub, or attempt home removal of the lesion', 'Protect from UV sun exposure'],
  nextStep: 'Prompt in-person dermatological evaluation and dermoscopy / biopsy strongly recommended.',
  disclaimer: 'AI-assisted information is for informational purposes only and does not constitute medical advice.',
}

// 9. Low Urgency Dermatology: Benign Nevus
const dermatologyBenignAnalysis = {
  id: 'derm_benign_003',
  type: 'dermatology',
  method: 'image',
  fileName: 'Benign_Nevus.jpg',
  analyzedAt: '2024-02-27T15:20:00Z',
  urgencyLevel: 'low',
  possibleConditions: [
    { name: 'Benign Melanocytic Nevus', confidence: 0.92, matchingSymptoms: ['Uniform color', 'Smooth regular borders'], description: 'Common harmless mole with uniform pigmentation and symmetry.' },
    { name: 'Seborrheic Keratosis', confidence: 0.41, matchingSymptoms: ['Waxy surface'], description: 'Non-cancerous skin growth common with aging.' },
  ],
  generalPrecautions: ['Continue routine periodic self-monitoring for changes in size, shape, or color'],
  nextStep: 'No acute intervention indicated. Monitor using ABCDE guidelines.',
  disclaimer: 'AI-assisted information is for informational purposes only and does not constitute medical advice.',
}

const history = [
  { id: 'rpt_critical_001', type: 'medical_report', label: 'Emergency Cardiac & Metabolic Panel', fileName: reportCriticalAnalysis.fileName, date: reportCriticalAnalysis.analyzedAt, urgency: 'critical', summary: '5 parameters · 4 critical alerts' },
  { id: 'img_critical_002', type: 'imaging', label: 'Emergency Chest X-Ray', fileName: imagingCriticalAnalysis.fileName, date: imagingCriticalAnalysis.analyzedAt, urgency: 'high', summary: 'Signs of right pneumothorax' },
  { id: 'derm_melanoma_002', type: 'dermatology', label: 'Suspicious Skin Lesion', fileName: dermatologyMelanomaAnalysis.fileName, date: dermatologyMelanomaAnalysis.analyzedAt, urgency: 'high', summary: 'Atypical pigment patterns (ABCDE)' },
  { id: 'rpt_001', type: 'medical_report', label: 'Blood Report Analysis', fileName: reportAnalysis.fileName, date: reportAnalysis.analyzedAt, urgency: 'moderate', summary: '3 parameters · 1 high priority' },
  { id: 'img_mri_003', type: 'imaging', label: 'Brain MRI Scan', fileName: imagingMriAnalysis.fileName, date: imagingMriAnalysis.analyzedAt, urgency: 'moderate', summary: 'No acute intracranial pathology' },
  { id: 'derm_001', type: 'dermatology', label: 'Skin Concern Analysis', fileName: dermatologyAnalysis.fileName, date: dermatologyAnalysis.analyzedAt, urgency: 'moderate', summary: '2 possible conditions identified' },
  { id: 'rpt_clean_002', type: 'medical_report', label: 'Executive Wellness Health Panel', fileName: reportCleanAnalysis.fileName, date: reportCleanAnalysis.analyzedAt, urgency: 'low', summary: '6 parameters · All normal' },
  { id: 'img_001', type: 'imaging', label: 'Routine Chest X-Ray', fileName: imagingAnalysis.fileName, date: imagingAnalysis.analyzedAt, urgency: 'low', summary: '2 findings · No high concern' },
  { id: 'derm_benign_003', type: 'dermatology', label: 'Benign Mole Assessment', fileName: dermatologyBenignAnalysis.fileName, date: dermatologyBenignAnalysis.analyzedAt, urgency: 'low', summary: 'Benign features confirmed' },
]

const schemes = [
  { id: 'scheme_001', name: 'Ayushman Bharat PM-JAY', department: 'Ministry of Health & Family Welfare', description: 'Provides health cover of Rs 5 lakh per family per year for secondary and tertiary care hospitalisation.', benefits: ['Rs 5 lakh annual health cover', 'Cashless and paperless treatment'], eligibility: ['BPL families', 'SECC database listed families'], documents: ['Aadhaar Card', 'Ration Card'], applicationInfo: 'Apply via the Ayushman Bharat portal or nearest CSC.', officialUrl: 'https://pmjay.gov.in', states: 'All India', category: 'hospitalisation' },
  { id: 'scheme_002', name: 'Pradhan Mantri Suraksha Bima Yojana', department: 'Ministry of Finance', description: 'Accident insurance offering cover for accidental death or disability.', benefits: ['Rs 2 lakh accidental death cover', 'Affordable annual premium'], eligibility: ['Age 18-70 years', 'Savings bank account holder'], documents: ['Aadhaar Card', 'Bank account details'], applicationInfo: 'Enroll through your bank branch or net banking portal.', officialUrl: 'https://jansuraksha.gov.in', states: 'All India', category: 'insurance' },
  { id: 'scheme_003', name: 'Rashtriya Arogya Nidhi', department: 'Ministry of Health & Family Welfare', description: 'Financial assistance for BPL patients with major life-threatening diseases.', benefits: ['Financial assistance for major illnesses'], eligibility: ['BPL families', 'Treatment at government hospitals'], documents: ['BPL Certificate', 'Medical certificate'], applicationInfo: 'Apply through the treating government hospital.', officialUrl: 'https://mohfw.gov.in', states: 'All India', category: 'financial_aid' },
  { id: 'scheme_004', name: 'Mahatma Jyotiba Phule Jan Arogya Yojana', department: 'Maharashtra Government', description: 'Maharashtra scheme providing cashless medical treatment support.', benefits: ['Annual cover', 'Cashless treatment at network hospitals'], eligibility: ['Maharashtra residents', 'Eligible ration card holders'], documents: ['Ration Card', 'Aadhaar Card'], applicationInfo: 'Apply at network hospitals or district health offices.', officialUrl: 'https://www.jeevandayee.gov.in', states: 'Maharashtra', category: 'state_scheme' },
  { id: 'scheme_005', name: 'Arogya Karnataka', department: 'Karnataka Health & Family Welfare', description: 'Universal healthcare scheme providing financial assistance for complex tertiary and secondary treatments.', benefits: ['Up to Rs 5 lakh for BPL and subsidized treatment for APL', 'Covers complex surgeries and oncology'], eligibility: ['Karnataka residents', 'Aadhaar card and Food security ration card holders'], documents: ['Aadhaar Card', 'Ration Card', 'Domicile certificate'], applicationInfo: 'Enroll at primary healthcare centers or public hospitals in Karnataka.', officialUrl: 'https://arogya.karnataka.gov.in', states: 'Karnataka', category: 'state_scheme' },
  { id: 'scheme_006', name: 'Mukhyamantri Amrutum (MAA) Yojana', department: 'Government of Gujarat', description: 'Tertiary medical care assistance scheme for lower income families in Gujarat.', benefits: ['Cashless coverage up to Rs 5 lakh per family per year', 'Travel allowance per visit'], eligibility: ['Gujarat domiciled families with annual income under specified thresholds', 'BPL card holders'], documents: ['MAA Card', 'Income Certificate', 'Aadhaar Card'], applicationInfo: 'Apply at Civic Centre, Taluka kiosk, or designated enrollment kiosk.', officialUrl: 'https://magujarat.com', states: 'Gujarat', category: 'state_scheme' },
  { id: 'scheme_007', name: 'Chief Minister Comprehensive Health Insurance Scheme', department: 'Tamil Nadu Health Department', description: 'Comprehensive cashless hospitalization scheme for families in Tamil Nadu.', benefits: ['Up to Rs 5 lakh annual cashless hospitalization', 'Covers 1,090 procedures and 52 diagnostic tests'], eligibility: ['Resident families in Tamil Nadu with eligible annual income certification'], documents: ['Ration card', 'Aadhaar Card', 'Village Administrative Officer (VAO) income certificate'], applicationInfo: 'Apply at District Collectorate or designated enrollment centers in Tamil Nadu.', officialUrl: 'https://cmchistn.com', states: 'Tamil Nadu', category: 'state_scheme' },
]

const analyses = {
  rpt_001: reportAnalysis,
  rpt_critical_001: reportCriticalAnalysis,
  rpt_clean_002: reportCleanAnalysis,
  img_001: imagingAnalysis,
  img_critical_002: imagingCriticalAnalysis,
  img_mri_003: imagingMriAnalysis,
  derm_001: dermatologyAnalysis,
  derm_melanoma_002: dermatologyMelanomaAnalysis,
  derm_benign_003: dermatologyBenignAnalysis,
}

module.exports = {
  user,
  mockUsers,
  history,
  schemes,
  analyses,
  reportCriticalAnalysis,
  reportCleanAnalysis,
  imagingCriticalAnalysis,
  imagingMriAnalysis,
  dermatologyMelanomaAnalysis,
  dermatologyBenignAnalysis,
}
