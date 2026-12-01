export type VisitStatus = 'مكتمل' | 'في الانتظار' | 'ملغي'

export type PatientVisit = {
  id: string
  date: string
  physician: string
  specialty: string
  clinic: string
  reason: string
  diagnosis: string
  status: VisitStatus
  complaint: string
  symptoms: string
  vitals: {
    bloodPressure: string
    heartRate: string
    temperature: string
    weight: string
    height: string
  }
  treatment: string
  notes: string
}

export type PatientMedication = {
  name: string
  dosage: string
  frequency: string
  duration: string
  prescribedAt: string
  physician: string
  status: 'حالي' | 'سابق'
}

export type PatientLab = {
  name: string
  date: string
  result: string
  status: 'طبيعي' | 'غير طبيعي' | 'قيد الانتظار'
  report: string
}

export type PatientDiagnosis = {
  code: string
  name: string
  diagnosedAt: string
  physician: string
  status: string
}

export type PatientDocument = {
  name: string
  type: string
  date: string
  size: string
}

export type Patient = {
  mrn: string
  name: string
  displayName: string
  age: number
  gender: string
  dateOfBirth: string
  phone: string
  email: string
  nationality: string
  nationalId: string
  address: string
  bloodType: string
  physician: string
  registrationDate: string
  tableRegistrationDate: string
  status: string
  avatar: string
  avatarClass: string
  nextAppointment: string
  appointmentTone: 'emerald' | 'sky' | 'muted'
  visitsCount: number
  lastVisit: string
  chronicConditions: string[]
  allergies: string[]
  alerts: string[]
  visits: PatientVisit[]
  medications: PatientMedication[]
  labs: PatientLab[]
  diagnoses: PatientDiagnosis[]
  documents: PatientDocument[]
}

const baseVitals = {
  bloodPressure: '135/85 mmHg',
  heartRate: '78 ن/د',
  temperature: '36.8 °م',
  weight: '82 كجم',
  height: '174 سم',
}

export const patients: Patient[] = [
  {
    mrn: 'MRN-9201',
    name: 'عبدالله صالح القحطاني',
    displayName: 'عبدالله صالح\nالقحطاني',
    age: 42,
    gender: 'ذكر',
    dateOfBirth: '12 يناير 1982',
    phone: '0504118923',
    email: 'abdullah.q@elitemedical.sa',
    nationality: 'سعودي',
    nationalId: '108392****',
    address: 'الرياض، حي السليمانية - طريق الملك عبد العزيز',
    bloodType: 'O+',
    physician: 'د. أحمد المنصور',
    registrationDate: '12 يناير 2024',
    tableRegistrationDate: '12 يناير\n2024',
    status: 'ملف نشط',
    avatar: 'ع',
    avatarClass: 'bg-blue-100 text-slate-900',
    nextAppointment: 'اليوم 10:00 ص\n(باطنة)',
    appointmentTone: 'emerald',
    visitsCount: 3,
    lastVisit: '15 سبتمبر 2024',
    chronicConditions: ['ارتفاع ضغط الدم (مرحلة 1)', 'اضطراب دهون الدم'],
    allergies: ['بنسلين (Penicillin)'],
    alerts: [
      'حساسية مفرطة للبنسلين — يُمنع صرف أي مضاد يحتوي على البنسلين.',
      'مراقبة ضغط الدم قبل كل كشف وتسجيل القراءة في الملف.',
      'التزامن مع مراجعة أمراض القلب كل 3 أشهر.',
    ],
    visits: [
      {
        id: '#VIS-4821',
        date: '15 سبتمبر 2024',
        physician: 'د. أحمد المنصور',
        specialty: 'باطنة وقلب',
        clinic: 'عيادة الباطنة والقلب (غرفة 102)',
        reason: 'فحص دوري وضبط جرعة خافض الضغط',
        diagnosis: 'ارتفاع ضغط الدم الأساسي (I10)',
        status: 'مكتمل',
        complaint: 'صداع متقطع في فترة الصباح وشعور بجهد بسيط عند المشي.',
        symptoms: 'صداع، تعب خفيف، لا توجد آلام صدرية.',
        vitals: baseVitals,
        treatment: 'استمرار Amlodipine 5mg صباحاً، تقليل الأملاح، متابعة الضغط منزلياً.',
        notes: 'المريض ملتزم بالجرعة. يُنصح بمراجعة بعد أسبوعين لمراقبة الاستجابة.',
      },
      {
        id: '#VIS-3902',
        date: '02 يونيو 2024',
        physician: 'د. سارة الشهري',
        specialty: 'جلدية وتجميل',
        clinic: 'عيادة الجلدية والتجميل (غرفة 105)',
        reason: 'طفح جلدي موسمي وحساسية دوائية',
        diagnosis: 'التهاب جلد تحسسي (L23)',
        status: 'مكتمل',
        complaint: 'طفح جلدي في الذراعين بعد تناول مضاد حيوي سابق.',
        symptoms: 'احمرار، حكة، تورم بسيط.',
        vitals: baseVitals,
        treatment: 'مضاد هيستاميني موضعي، إيقاف الدواء المسبب، مراجعة بعد أسبوع.',
        notes: 'تم تسجيل تحذير الحساسية بشكل دائم في الملف الطبي.',
      },
      {
        id: '#VIS-1104',
        date: '19 أغسطس 2023',
        physician: 'د. أحمد المنصور',
        specialty: 'باطنة وقلب',
        clinic: 'عيادة الباطنة والقلب (غرفة 102)',
        reason: 'فتح ملف جديد وفحوصات شاملة',
        diagnosis: 'فحص عام (Z00.0)',
        status: 'مكتمل',
        complaint: 'لا توجد شكوى رئيسية، طلب فحص دوري شامل.',
        symptoms: 'لا توجد أعراض.',
        vitals: baseVitals,
        treatment: 'إجراء فحوصات مخبرية شاملة وتحديث بيانات الهوية.',
        notes: 'تم إنشاء الملف الطبي وتسجيل بيانات العنوان الوطني.',
      },
    ],
    medications: [
      {
        name: 'Amlodipine 5mg',
        dosage: 'قرص واحد',
        frequency: 'صباحاً بعد الإفطار',
        duration: '30 يوماً',
        prescribedAt: '15 سبتمبر 2024',
        physician: 'د. أحمد المنصور',
        status: 'حالي',
      },
      {
        name: 'Atorvastatin 20mg',
        dosage: 'قرص واحد',
        frequency: 'مساءً',
        duration: '90 يوماً',
        prescribedAt: '15 سبتمبر 2024',
        physician: 'د. أحمد المنصور',
        status: 'حالي',
      },
      {
        name: 'Cetirizine 10mg',
        dosage: 'قرص واحد',
        frequency: 'عند الحاجة',
        duration: '7 أيام',
        prescribedAt: '02 يونيو 2024',
        physician: 'د. سارة الشهري',
        status: 'سابق',
      },
    ],
    labs: [
      {
        name: 'تحليل الدهون الكامل (Lipid Profile)',
        date: '15 سبتمبر 2024',
        result: 'LDL: 142 mg/dL',
        status: 'غير طبيعي',
        report: 'ارتفاع طفيف في LDL. يُنصح باستمرار النظام الغذائي والدواء وإعادة الفحص بعد 3 أشهر.',
      },
      {
        name: 'وظائف الكلى (Creatinine)',
        date: '15 سبتمبر 2024',
        result: '0.98 mg/dL',
        status: 'طبيعي',
        report: 'النتيجة ضمن المعدل الطبيعي.',
      },
      {
        name: 'صورة دم كاملة (CBC)',
        date: '02 يونيو 2024',
        result: 'Hb: 14.2 g/dL',
        status: 'طبيعي',
        report: 'لا توجد مؤشرات على فقر دم أو التهاب حاد.',
      },
    ],
    diagnoses: [
      { code: 'I10', name: 'ارتفاع ضغط الدم الأساسي', diagnosedAt: '12 يناير 2024', physician: 'د. أحمد المنصور', status: 'نشط' },
      { code: 'E78.5', name: 'اضطراب دهون الدم غير المحدد', diagnosedAt: '12 يناير 2024', physician: 'د. أحمد المنصور', status: 'نشط' },
      { code: 'L23', name: 'التهاب جلد تحسسي', diagnosedAt: '02 يونيو 2024', physician: 'د. سارة الشهري', status: 'مسيطر عليه' },
    ],
    documents: [
      { name: 'تقرير الفحص الدوري.pdf', type: 'تقرير طبي', date: '15 سبتمبر 2024', size: '1.2 MB' },
      { name: 'نتائج تحليل الدهون.pdf', type: 'نتيجة مختبر', date: '15 سبتمبر 2024', size: '480 KB' },
      { name: 'صورة الهوية الوطنية.pdf', type: 'مستند هوية', date: '12 يناير 2024', size: '620 KB' },
    ],
  },
  {
    mrn: 'MRN-8452',
    name: 'سارة محمد العتيبي',
    displayName: 'سارة محمد\nالعتيبي',
    age: 29,
    gender: 'أنثى',
    dateOfBirth: '02 أكتوبر 1995',
    phone: '0552399104',
    email: 'sara.m@elitemedical.sa',
    nationality: 'سعودية',
    nationalId: '103948****',
    address: 'الرياض، حي الملز - شارع العليا',
    bloodType: 'A+',
    physician: 'د. سارة الشهري',
    registrationDate: '02 أكتوبر 2024',
    tableRegistrationDate: '02 أكتوبر\n2024',
    status: 'مكتمل البيانات',
    avatar: 'س',
    avatarClass: 'bg-blue-100 text-slate-900',
    nextAppointment: 'اليوم 11:30 ص\n(جلدية)',
    appointmentTone: 'sky',
    visitsCount: 2,
    lastVisit: '02 أكتوبر 2024',
    chronicConditions: ['حساسية موسمية'],
    allergies: ['لا توجد حساسية دوائية مسجلة'],
    alerts: ['مراجعة الجلدية دورياً كل 6 أشهر.'],
    visits: [
      {
        id: '#VIS-5102',
        date: '02 أكتوبر 2024',
        physician: 'د. سارة الشهري',
        specialty: 'جلدية وتجميل',
        clinic: 'عيادة الجلدية والتجميل (غرفة 105)',
        reason: 'مراجعة دورية لحب الشباب',
        diagnosis: 'حب الشباب (L70.0)',
        status: 'مكتمل',
        complaint: 'استمرار بثور بسيطة في منطقة الوجه.',
        symptoms: 'احمرار بسيط، لا توجد ألم.',
        vitals: { ...baseVitals, bloodPressure: '118/76 mmHg', weight: '58 كجم', height: '163 سم' },
        treatment: 'كريم موضعي مرتين يومياً، مراجعة بعد 6 أسابيع.',
        notes: 'التزام جيد بالخطة العلاجية.',
      },
    ],
    medications: [
      { name: 'Adapalene 0.1%', dosage: 'طبقة رقيقة', frequency: 'مساءً', duration: '45 يوماً', prescribedAt: '02 أكتوبر 2024', physician: 'د. سارة الشهري', status: 'حالي' },
    ],
    labs: [
      { name: 'فحص التهاب الجلد', date: '02 أكتوبر 2024', result: 'سلبي', status: 'طبيعي', report: 'لا توجد علامات التهاب بكتيري.' },
    ],
    diagnoses: [
      { code: 'L70.0', name: 'حب الشباب', diagnosedAt: '02 أكتوبر 2024', physician: 'د. سارة الشهري', status: 'نشط' },
    ],
    documents: [
      { name: 'خطة علاج الجلدية.pdf', type: 'خطة علاج', date: '02 أكتوبر 2024', size: '340 KB' },
    ],
  },
  {
    mrn: 'MRN-7811',
    name: 'فيصل فهد الدوسري',
    displayName: 'فيصل فهد\nالدوسري',
    age: 55,
    gender: 'ذكر',
    dateOfBirth: '19 أغسطس 1969',
    phone: '0541103290',
    email: 'faisal.d@elitemedical.sa',
    nationality: 'سعودي',
    nationalId: '104471****',
    address: 'الرياض، حي النرجس',
    bloodType: 'B+',
    physician: 'د. أحمد المنصور',
    registrationDate: '19 أغسطس 2023',
    tableRegistrationDate: '19 أغسطس\n2023',
    status: 'ملف مؤرشف',
    avatar: 'ف',
    avatarClass: 'bg-sky-950 text-white',
    nextAppointment: 'لا توجد مواعيد مجدولة',
    appointmentTone: 'muted',
    visitsCount: 1,
    lastVisit: '19 أغسطس 2023',
    chronicConditions: ['سكري النوع الثاني'],
    allergies: ['أسبرين (Aspirin)'],
    alerts: ['مراجعة مستوى السكر قبل أي إجراء علاجي.'],
    visits: [
      {
        id: '#VIS-2201',
        date: '19 أغسطس 2023',
        physician: 'د. أحمد المنصور',
        specialty: 'باطنة وقلب',
        clinic: 'عيادة الباطنة والقلب (غرفة 102)',
        reason: 'فحص دوري لمتابعة السكري',
        diagnosis: 'سكري النوع الثاني (E11)',
        status: 'مكتمل',
        complaint: 'مراجعة دورية دون شكوى.',
        symptoms: 'لا توجد أعراض.',
        vitals: { ...baseVitals, bloodPressure: '128/82 mmHg' },
        treatment: 'متابعة السكر ومراجعة غذائية.',
        notes: 'يُنصح بزيارة دورية كل 6 أشهر.',
      },
    ],
    medications: [
      { name: 'Metformin 1000mg', dosage: 'قرص واحد', frequency: 'مرتين يومياً', duration: '90 يوماً', prescribedAt: '19 أغسطس 2023', physician: 'د. أحمد المنصور', status: 'حالي' },
    ],
    labs: [
      { name: 'السكر التراكمي (HbA1c)', date: '19 أغسطس 2023', result: '7.1%', status: 'غير طبيعي', report: 'مراقبة مستوى السكر وتعديل الجرعة حسب النتيجة.' },
    ],
    diagnoses: [
      { code: 'E11', name: 'سكري النوع الثاني', diagnosedAt: '19 أغسطس 2023', physician: 'د. أحمد المنصور', status: 'نشط' },
    ],
    documents: [],
  },
  {
    mrn: 'MRN-6923',
    name: 'نورة خالد الشمري',
    displayName: 'نورة خالد الشمري',
    age: 34,
    gender: 'أنثى',
    dateOfBirth: '05 فبراير 1990',
    phone: '0567781294',
    email: 'noura.s@elitemedical.sa',
    nationality: 'سعودية',
    nationalId: '109283****',
    address: 'الرياض، حي الياسمين',
    bloodType: 'AB+',
    physician: 'د. وليد الزهراني',
    registrationDate: '05 فبراير 2024',
    tableRegistrationDate: '05 فبراير\n2024',
    status: 'ملف نشط',
    avatar: 'ن',
    avatarClass: 'bg-teal-200 text-emerald-700',
    nextAppointment: 'اليوم 01:15 م\n(أطفال)',
    appointmentTone: 'emerald',
    visitsCount: 2,
    lastVisit: '05 فبراير 2024',
    chronicConditions: ['لا توجد أمراض مزمنة'],
    allergies: ['لا توجد حساسية مسجلة'],
    alerts: ['لا توجد تحذيرات طبية حرجة.'],
    visits: [
      {
        id: '#VIS-3340',
        date: '05 فبراير 2024',
        physician: 'د. وليد الزهراني',
        specialty: 'طب أطفال',
        clinic: 'عيادة طب الأطفال (غرفة 108)',
        reason: 'متابعة نمو وتطوير',
        diagnosis: 'فحص دوري (Z00.1)',
        status: 'مكتمل',
        complaint: 'مراجعة دورية.',
        symptoms: 'لا توجد أعراض.',
        vitals: { ...baseVitals, weight: '62 كجم', height: '165 سم' },
        treatment: 'لا يوجد علاج، يُنصح بمتابعة دورية.',
        notes: 'المؤشرات ضمن المعدل الطبيعي.',
      },
    ],
    medications: [],
    labs: [],
    diagnoses: [],
    documents: [],
  },
  {
    mrn: 'MRN-5310',
    name: 'ماجد إبراهيم الغامدي',
    displayName: 'ماجد إبراهيم\nالغامدي',
    age: 48,
    gender: 'ذكر',
    dateOfBirth: '18 أكتوبر 1976',
    phone: '0533319022',
    email: 'majed.g@elitemedical.sa',
    nationality: 'سعودي',
    nationalId: '108392****',
    address: 'الرياض، حي العزيزية',
    bloodType: 'A-',
    physician: 'د. سارة الشهري',
    registrationDate: '18 أكتوبر 2024',
    tableRegistrationDate: '18 أكتوبر\n2024',
    status: 'ملف نشط',
    avatar: 'م',
    avatarClass: 'bg-blue-100 text-slate-900',
    nextAppointment: 'الأحد القادم 09:30 ص',
    appointmentTone: 'sky',
    visitsCount: 1,
    lastVisit: '18 أكتوبر 2024',
    chronicConditions: ['لا توجد أمراض مزمنة'],
    allergies: ['لا توجد حساسية مسجلة'],
    alerts: ['لا توجد تحذيرات طبية حرجة.'],
    visits: [
      {
        id: '#VIS-6120',
        date: '18 أكتوبر 2024',
        physician: 'د. سارة الشهري',
        specialty: 'جلدية وتجميل',
        clinic: 'عيادة الجلدية والتجميل (غرفة 105)',
        reason: 'استشارة جلدية أولية',
        diagnosis: 'استشارة عامة (Z00.0)',
        status: 'مكتمل',
        complaint: 'جفاف بسيط في اليدين.',
        symptoms: 'جفاف، لا توجد حكة.',
        vitals: { ...baseVitals, weight: '78 كجم' },
        treatment: 'مرطب طبي مرتين يومياً.',
        notes: 'لا توجد مؤشرات مرضية.',
      },
    ],
    medications: [],
    labs: [],
    diagnoses: [],
    documents: [],
  },
]

export function findPatientByMrn(mrn?: string | null): Patient {
  return patients.find((patient) => patient.mrn === mrn) ?? patients[0]
}
