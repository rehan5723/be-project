/**
 * mockData.js — centralised mock data for Swasthya Setu.
 *
 * Structure mirrors what the real ML/backend API will eventually return.
 * All UI components consume data from here (or the API service).
 */

/* ── User Profiles ───────────────────────────────────── */
export const MOCK_USER = {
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

export const MOCK_USERS = [
  MOCK_USER,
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

/* ── Medical Report Analyses ────────────────────────── */
// Baseline moderate report
export const MOCK_REPORT_ANALYSIS = {
  id: 'rpt_001',
  type: 'medical_report',
  fileName: 'Blood_Report_Jan2024.pdf',
  analyzedAt: '2024-01-15T10:30:00Z',
  urgencyLevel: 'moderate',
  summary: {
    total: 18,
    normal: 14,
    attention: 3,
    highPriority: 1,
  },
  parameters: [
    { name: 'Hemoglobin',   value: 13.5, unit: 'g/dL',     refMin: 13.0, refMax: 17.5, status: 'normal'    },
    { name: 'RBC Count',    value: 4.8,  unit: 'mil/μL',    refMin: 4.5,  refMax: 5.5,  status: 'normal'    },
    { name: 'WBC Count',    value: 9800, unit: '/μL',        refMin: 4000, refMax: 11000,status: 'attention' },
    { name: 'Platelets',    value: 215,  unit: 'thou/μL',   refMin: 150,  refMax: 400,  status: 'normal'    },
    { name: 'Vitamin D',    value: 14.2, unit: 'ng/mL',     refMin: 30,   refMax: 100,  status: 'high'      },
    { name: 'Vitamin B12',  value: 280,  unit: 'pg/mL',     refMin: 200,  refMax: 900,  status: 'attention' },
    { name: 'Iron',         value: 72,   unit: 'μg/dL',     refMin: 60,   refMax: 170,  status: 'normal'    },
    { name: 'Serum Glucose',value: 98,   unit: 'mg/dL',     refMin: 70,   refMax: 100,  status: 'normal'    },
    { name: 'HbA1c',        value: 5.4,  unit: '%',          refMin: 0,    refMax: 5.6,  status: 'normal'    },
    { name: 'Total Cholesterol', value: 198, unit: 'mg/dL', refMin: 0,    refMax: 200,  status: 'attention' },
    { name: 'HDL',          value: 52,   unit: 'mg/dL',     refMin: 40,   refMax: 60,   status: 'normal'    },
    { name: 'LDL',          value: 128,  unit: 'mg/dL',     refMin: 0,    refMax: 130,  status: 'normal'    },
    { name: 'Triglycerides',value: 130,  unit: 'mg/dL',     refMin: 0,    refMax: 150,  status: 'normal'    },
    { name: 'Creatinine',   value: 1.0,  unit: 'mg/dL',     refMin: 0.7,  refMax: 1.2,  status: 'normal'    },
    { name: 'Urea',         value: 24,   unit: 'mg/dL',     refMin: 7,    refMax: 25,   status: 'normal'    },
    { name: 'SGPT (ALT)',   value: 32,   unit: 'U/L',        refMin: 7,    refMax: 56,   status: 'normal'    },
    { name: 'SGOT (AST)',   value: 28,   unit: 'U/L',        refMin: 10,   refMax: 40,   status: 'normal'    },
    { name: 'TSH',          value: 2.3,  unit: 'mIU/L',     refMin: 0.4,  refMax: 4.0,  status: 'normal'    },
  ],
  explanation: {
    simple:
      'Your blood report shows 14 values within the provided reference ranges. Three values (WBC Count, Vitamin B12, and Total Cholesterol) are near the upper boundaries of their reference ranges and may benefit from monitoring. One value — Vitamin D — is reported below the reference range provided in this report.',
    detailed:
      'Vitamin D at 14.2 ng/mL is below the lower reference limit of 30 ng/mL listed in your report. Vitamin D plays a role in calcium absorption and immune function. WBC at 9,800/μL is within range but elevated compared to mid-range values. Vitamin B12 at 280 pg/mL is within range but toward the lower end. Total Cholesterol is near the upper threshold at 198 mg/dL.',
  },
  nextStep:
    'Consider discussing Vitamin D with a healthcare professional, particularly regarding supplementation. Follow up on WBC trends if symptoms such as fever or fatigue are present.',
  disclaimer:
    'AI-assisted information is for informational purposes only and does not constitute a medical diagnosis or medical advice. Consult a qualified healthcare professional for medical concerns.',
}

// Critical emergency report
export const MOCK_REPORT_CRITICAL = {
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

// Clean all-normal report
export const MOCK_REPORT_CLEAN = {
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

/* ── Imaging Analyses ───────────────────────────────── */
// Baseline chest X-Ray
export const MOCK_IMAGING_ANALYSIS = {
  id: 'img_001',
  type: 'xray',
  fileName: 'Chest_XRay_Jan2024.jpg',
  analyzedAt: '2024-01-16T14:20:00Z',
  urgencyLevel: 'low',
  region: 'Chest',
  findings: [
    { label: 'Lung fields', finding: 'Appear clear bilaterally', confidence: 0.91 },
    { label: 'Heart size',  finding: 'Within normal limits for view', confidence: 0.88 },
    { label: 'Costophrenic angles', finding: 'Appear sharp bilaterally', confidence: 0.86 },
    { label: 'Bony structures', finding: 'No obvious fracture detected', confidence: 0.84 },
    { label: 'Mediastinum', finding: 'Appears within normal limits', confidence: 0.79 },
  ],
  summary:
    'Preliminary AI-assisted review of the uploaded chest X-ray image did not detect findings of high concern. Lung fields appear clear.',
  nextStep:
    'A qualified radiologist should formally review this image. If symptoms persist, seek medical follow-up.',
  disclaimer:
    'AI-assisted information is for informational purposes only and does not constitute a medical diagnosis or medical advice.',
}

// Critical imaging: Acute pneumothorax
export const MOCK_IMAGING_CRITICAL = {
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

// MRI Imaging: Brain
export const MOCK_IMAGING_MRI = {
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

/* ── Dermatology Analyses ───────────────────────────── */
export const MOCK_DERMATOLOGY_ANALYSIS = {
  id: 'derm_001',
  type: 'dermatology',
  method: 'image',
  fileName: 'Skin_Image.jpg',
  analyzedAt: '2024-01-17T09:10:00Z',
  urgencyLevel: 'moderate',
  possibleConditions: [
    {
      name: 'Contact Dermatitis',
      confidence: 0.72,
      matchingSymptoms: ['Redness', 'Itching', 'Localized rash', 'Dry skin'],
      description: 'An inflammation of the skin that occurs when contact with a substance causes a reaction.',
    },
    {
      name: 'Atopic Eczema',
      confidence: 0.58,
      matchingSymptoms: ['Itching', 'Dry skin', 'Redness'],
      description: 'A chronic condition that makes skin red, dry and itchy.',
    },
    {
      name: 'Psoriasis (mild)',
      confidence: 0.34,
      matchingSymptoms: ['Redness', 'Dry skin'],
      description: 'An immune-mediated condition causing skin cells to build up.',
    },
  ],
  generalPrecautions: [
    'Avoid scratching the affected area',
    'Keep skin moisturised with fragrance-free products',
    'Avoid known irritants such as harsh soaps',
  ],
  thingsToAvoid: ['Scented soaps, perfumes, and synthetic fabrics', 'Hot showers', 'Scratching'],
  whenToSeek: 'Seek professional evaluation if the rash spreads rapidly, is accompanied by fever, or does not improve within a week.',
  disclaimer: 'AI-assisted information is for informational purposes only and does not constitute medical advice.',
}

export const MOCK_DERMATOLOGY_MELANOMA = {
  id: 'derm_melanoma_002',
  type: 'dermatology',
  method: 'image',
  fileName: 'Suspicious_Pigmented_Lesion.jpg',
  analyzedAt: '2024-02-25T13:40:00Z',
  urgencyLevel: 'high',
  possibleConditions: [
    {
      name: 'Suspicious Melanocytic Lesion / Melanoma Rule-out',
      confidence: 0.84,
      matchingSymptoms: ['Asymmetry', 'Border irregularity', 'Color variation (>2 colors)', 'Recent change in diameter'],
      description: 'Lesion exhibiting atypical dermatoscopic features matching ABCDE criteria.',
    },
    {
      name: 'Dysplastic Nevus',
      confidence: 0.65,
      matchingSymptoms: ['Atypical border', 'Hyperpigmentation'],
      description: 'Atypical mole requiring histological distinction.',
    },
  ],
  generalPrecautions: ['Do not scratch, rub, or attempt home removal of the lesion', 'Protect from UV sun exposure'],
  nextStep: 'Prompt in-person dermatological evaluation and dermoscopy / biopsy strongly recommended.',
  disclaimer: 'AI-assisted information is for informational purposes only and does not constitute medical advice.',
}

export const MOCK_DERMATOLOGY_BENIGN = {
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

/* ── Government Schemes ──────────────────────────────── */
export const MOCK_GOVERNMENT_SCHEMES = [
  {
    id: 'scheme_001',
    name: 'Ayushman Bharat PM-JAY',
    department: 'Ministry of Health & Family Welfare',
    description: 'Provides health cover of ₹5 lakh per family per year for secondary and tertiary care hospitalisation.',
    benefits: ['₹5 lakh annual health cover', 'Cashless & paperless treatment', '1,574+ medical packages covered'],
    eligibility: ['BPL families', 'SECC database listed families', 'No restriction on family size or age'],
    documents: ['Aadhaar Card', 'Ration Card', 'SECC/BPL Certificate'],
    applicationInfo: 'Apply via Ayushman Bharat portal or nearest Common Service Centre (CSC).',
    officialUrl: 'https://pmjay.gov.in',
    states: 'All India',
    category: 'hospitalisation',
  },
  {
    id: 'scheme_002',
    name: 'Pradhan Mantri Suraksha Bima Yojana',
    department: 'Ministry of Finance',
    description: 'Accident insurance scheme offering ₹2 lakh cover for accidental death or disability at ₹20/year premium.',
    benefits: ['₹2 lakh cover for accidental death', '₹1 lakh for partial disability', 'Affordable ₹20/year premium'],
    eligibility: ['Age 18–70 years', 'Savings bank account holder', 'Aadhaar-linked account preferred'],
    documents: ['Aadhaar Card', 'Bank account details'],
    applicationInfo: 'Enroll through your bank branch or net banking portal.',
    officialUrl: 'https://jansuraksha.gov.in',
    states: 'All India',
    category: 'insurance',
  },
  {
    id: 'scheme_003',
    name: 'Rashtriya Arogya Nidhi',
    department: 'Ministry of Health & Family Welfare',
    description: 'Provides financial assistance to BPL patients suffering from major life-threatening diseases requiring hospitalisation.',
    benefits: ['Financial assistance for major illnesses', 'Covers cancer, heart surgery, kidney transplant & more'],
    eligibility: ['BPL families', 'Treatment at government hospitals', 'Specific life-threatening conditions'],
    documents: ['BPL Certificate', 'Medical certificate from govt hospital', 'Aadhaar Card'],
    applicationInfo: 'Apply through the treating government hospital.',
    officialUrl: 'https://mohfw.gov.in',
    states: 'All India',
    category: 'financial_aid',
  },
  {
    id: 'scheme_004',
    name: 'Mahatma Jyotiba Phule Jan Arogya Yojana',
    department: 'Maharashtra Government',
    description: 'Maharashtra-specific scheme providing cashless medical treatment up to ₹1.5 lakh per year.',
    benefits: ['₹1.5 lakh annual cover', 'Cashless treatment at network hospitals', '996+ medical & surgical procedures'],
    eligibility: ['Maharashtra residents', 'Yellow/Orange/White ration card holders', 'Farmers and their families'],
    documents: ['Ration Card', 'Aadhaar Card', 'Maharashtra domicile proof'],
    applicationInfo: 'Apply at network hospitals or district health offices in Maharashtra.',
    officialUrl: 'https://www.jeevandayee.gov.in',
    states: 'Maharashtra',
    category: 'state_scheme',
  },
  {
    id: 'scheme_005',
    name: 'Arogya Karnataka',
    department: 'Karnataka Health & Family Welfare',
    description: 'Universal healthcare scheme providing financial assistance for complex tertiary and secondary treatments.',
    benefits: ['Up to ₹5 lakh for BPL and subsidized treatment for APL', 'Covers complex surgeries and oncology'],
    eligibility: ['Karnataka residents', 'Aadhaar card and Food security ration card holders'],
    documents: ['Aadhaar Card', 'Ration Card', 'Domicile certificate'],
    applicationInfo: 'Enroll at primary healthcare centers or public hospitals in Karnataka.',
    officialUrl: 'https://arogya.karnataka.gov.in',
    states: 'Karnataka',
    category: 'state_scheme',
  },
  {
    id: 'scheme_006',
    name: 'Mukhyamantri Amrutum (MAA) Yojana',
    department: 'Government of Gujarat',
    description: 'Tertiary medical care assistance scheme for lower income families in Gujarat.',
    benefits: ['Cashless coverage up to ₹5 lakh per family per year', 'Travel allowance per visit'],
    eligibility: ['Gujarat domiciled families with annual income under specified thresholds', 'BPL card holders'],
    documents: ['MAA Card', 'Income Certificate', 'Aadhaar Card'],
    applicationInfo: 'Apply at Civic Centre, Taluka kiosk, or designated enrollment kiosk.',
    officialUrl: 'https://magujarat.com',
    states: 'Gujarat',
    category: 'state_scheme',
  },
  {
    id: 'scheme_007',
    name: 'Chief Minister Comprehensive Health Insurance Scheme',
    department: 'Tamil Nadu Health Department',
    description: 'Comprehensive cashless hospitalization scheme for families in Tamil Nadu.',
    benefits: ['Up to ₹5 lakh annual cashless hospitalization', 'Covers 1,090 procedures and 52 diagnostic tests'],
    eligibility: ['Resident families in Tamil Nadu with eligible annual income certification'],
    documents: ['Ration card', 'Aadhaar Card', 'Village Administrative Officer (VAO) income certificate'],
    applicationInfo: 'Apply at District Collectorate or designated enrollment centers in Tamil Nadu.',
    officialUrl: 'https://cmchistn.com',
    states: 'Tamil Nadu',
    category: 'state_scheme',
  },
]

/* ── Analysis History ────────────────────────────────── */
export const MOCK_HISTORY = [
  { id: 'rpt_critical_001', type: 'medical_report', label: 'Emergency Cardiac & Metabolic Panel', fileName: 'Emergency_Cardiac_Metabolic_Panel.pdf', date: '2024-02-10T04:15:00Z', urgency: 'critical', summary: '5 parameters · 4 critical alerts' },
  { id: 'img_critical_002', type: 'imaging', label: 'Emergency Chest X-Ray', fileName: 'Chest_XRay_Acute_Pneumothorax.jpg', date: '2024-02-20T16:45:00Z', urgency: 'high', summary: 'Signs of right pneumothorax' },
  { id: 'derm_melanoma_002', type: 'dermatology', label: 'Suspicious Skin Lesion', fileName: 'Suspicious_Pigmented_Lesion.jpg', date: '2024-02-25T13:40:00Z', urgency: 'high', summary: 'Atypical pigment patterns (ABCDE)' },
  { id: 'rpt_001', type: 'medical_report', label: 'Blood Report Analysis', fileName: 'Blood_Report_Jan2024.pdf', date: '2024-01-15T10:30:00Z', urgency: 'moderate', summary: '18 parameters · 1 high priority' },
  { id: 'img_mri_003', type: 'imaging', label: 'Brain MRI Scan', fileName: 'Brain_MRI_Axial_T2.dcm', date: '2024-02-22T09:30:00Z', urgency: 'moderate', summary: 'No acute intracranial pathology' },
  { id: 'derm_001', type: 'dermatology', label: 'Skin Concern Analysis', fileName: 'Skin_Image.jpg', date: '2024-01-17T09:10:00Z', urgency: 'moderate', summary: '3 possible conditions identified' },
  { id: 'rpt_clean_002', type: 'medical_report', label: 'Executive Wellness Health Panel', fileName: 'Executive_Health_Checkup_AllNormal.pdf', date: '2024-02-18T11:00:00Z', urgency: 'low', summary: '6 parameters · All normal' },
  { id: 'img_001', type: 'imaging', label: 'Chest X-Ray Analysis', fileName: 'Chest_XRay_Jan2024.jpg', date: '2024-01-16T14:20:00Z', urgency: 'low', summary: '5 findings · No high concern' },
  { id: 'derm_benign_003', type: 'dermatology', label: 'Benign Mole Assessment', fileName: 'Benign_Nevus.jpg', date: '2024-02-27T15:20:00Z', urgency: 'low', summary: 'Benign features confirmed' },
]

export const MOCK_ANALYSES = {
  rpt_001: MOCK_REPORT_ANALYSIS,
  rpt_critical_001: MOCK_REPORT_CRITICAL,
  rpt_clean_002: MOCK_REPORT_CLEAN,
  img_001: MOCK_IMAGING_ANALYSIS,
  img_critical_002: MOCK_IMAGING_CRITICAL,
  img_mri_003: MOCK_IMAGING_MRI,
  derm_001: MOCK_DERMATOLOGY_ANALYSIS,
  derm_melanoma_002: MOCK_DERMATOLOGY_MELANOMA,
  derm_benign_003: MOCK_DERMATOLOGY_BENIGN,
}
