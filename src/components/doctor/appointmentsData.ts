export type AppointmentStatus = 'waiting' | 'in_progress' | 'completed'

export type VitalTone = 'normal' | 'warning'

export type VitalReading = {
  label: string
  value: string
  unit: string
  status: string
  tone: VitalTone
}

export type AppointmentVitals = {
  bloodPressure: VitalReading
  pulse: VitalReading
  temperature: VitalReading
  rbs: VitalReading
}

export type Appointment = {
  id: string
  queueCode: string
  time: string
  period: 'ص' | 'م'
  mrn: string
  patientId: string
  patient: string
  age: number
  gender: 'ذكر' | 'أنثى'
  reason: string
  status: AppointmentStatus
  statusNote?: string
  priority: number
  clinicId: string
  phone: string
  bloodType: string
  allergies: string[]
  complaint: string
  vitals: AppointmentVitals
}

export type Doctor = {
  id: string
  name: string
  role: 'doctor'
  clinicId: string
  authorizedClinics: string[]
}

/**
 * Signed-in demo doctor. This is the frontend authorization boundary only:
 * the real API must enforce the same clinic assignment before returning data.
 */
export const signedInDoctor: Doctor = {
  id: 'DR-402',
  name: 'د. أحمد المنصور',
  role: 'doctor',
  clinicId: 'CL-402',
  authorizedClinics: ['CL-402'],
}

export const clinic = {
  id: 'CL-402',
  name: 'مجمع النخبة الطبي',
  department: 'عيادة الباطنة التخصصية',
}

export const statusMeta: Record<
  AppointmentStatus,
  { label: string; tabLabel: string; badge: string; dot: string }
> = {
  waiting: {
    label: 'انتظار بالصالة',
    tabLabel: 'بالانتظار',
    badge: 'bg-amber-100 text-amber-900',
    dot: 'bg-amber-600',
  },
  in_progress: {
    label: 'بالعيادة الآن',
    tabLabel: 'قيد الكشف',
    badge: 'bg-emerald-100 text-emerald-800',
    dot: 'bg-emerald-700',
  },
  completed: {
    label: 'تم الفحص والمغادرة',
    tabLabel: 'المكتملة',
    badge: 'bg-blue-50 text-slate-700',
    dot: 'bg-slate-300',
  },
}

const vital = (
  label: string,
  value: string,
  unit: string,
  status: string,
  tone: VitalTone = 'normal',
): VitalReading => ({ label, value, unit, status, tone })

const vitals = (
  bloodPressure: string,
  pulse: string,
  temperature: string,
  rbs: string,
  bloodPressureStatus = 'منضبط',
): AppointmentVitals => ({
  bloodPressure: vital('ضغط الدم (BP)', bloodPressure, 'mmHg', bloodPressureStatus, bloodPressureStatus === 'منضبط' ? 'normal' : 'warning'),
  pulse: vital('النبض (Pulse)', pulse, 'bpm', 'مستقر طبيعي'),
  temperature: vital('الحرارة (Temp)', temperature, '°C', 'طبيعي'),
  rbs: vital('السكر العشوائي (RBS)', rbs, 'mg/dL', 'منضبط'),
})

export const appointments: Appointment[] = [
  {
    id: 'APT-A11',
    queueCode: 'A-11',
    time: '10:00',
    period: 'ص',
    mrn: '9201',
    patientId: 'MRN-9201',
    patient: 'طارق عبد الرحمن الهاشمي',
    age: 48,
    gender: 'ذكر',
    reason: 'متابعة ضغط الدم وتعديل الدهون',
    status: 'in_progress',
    priority: 0,
    clinicId: 'CL-402',
    phone: '0504118923',
    bloodType: 'A+',
    allergies: ['حساسية شديدة من مشتقات البنسلين (Penicillin Allergy)'],
    complaint:
      '"مراجعة دورية لضبط جرعة دواء الضغط وتجديد تحاليل إنزيمات الكبد والدهون الثلاثية بعد 3 أشهر من العلاج."',
    vitals: vitals('135/85', '76', '37.1', '118', 'مرتفع طفيف'),
  },
  {
    id: 'APT-A12',
    queueCode: 'A-12',
    time: '10:20',
    period: 'ص',
    mrn: '8432',
    patientId: 'MRN-8452',
    patient: 'سارة إبراهيم القحطاني',
    age: 32,
    gender: 'أنثى',
    reason: 'صداع نصفي حاد وإرهاق عام',
    status: 'waiting',
    statusNote: 'انتظار (5 د)',
    priority: 1,
    clinicId: 'CL-402',
    phone: '0552399104',
    bloodType: 'A+',
    allergies: ['حساسية دوائية مسجلة'],
    complaint: '"صداع متكرر في الجانب الأيمن مع رغبة في النوم، بدأ اليوم قبل ساعتين."',
    vitals: vitals('122/78', '82', '36.9', '104'),
  },
  {
    id: 'APT-A13',
    queueCode: 'A-13',
    time: '10:40',
    period: 'ص',
    mrn: '7119',
    patientId: 'MRN-7811',
    patient: 'خالد بن منصور الدوسري',
    age: 61,
    gender: 'ذكر',
    reason: 'استشارة نتائج تحاليل السكري',
    status: 'waiting',
    statusNote: 'تم الوصول',
    priority: 2,
    clinicId: 'CL-402',
    phone: '0541103290',
    bloodType: 'B+',
    allergies: [],
    complaint: '"مراجعة نتيجة السكر التراكمي ومناقشة تعديل النظام الغذائي."',
    vitals: vitals('128/82', '74', '36.7', '126'),
  },
  {
    id: 'APT-A16',
    queueCode: 'A-16',
    time: '11:20',
    period: 'ص',
    mrn: '9512',
    patientId: 'MRN-6923',
    patient: 'هدى ناصر العتيبي',
    age: 29,
    gender: 'أنثى',
    reason: 'خفقان وإرهاق عام',
    status: 'waiting',
    statusNote: 'انتظار (12 د)',
    priority: 3,
    clinicId: 'CL-402',
    phone: '0567781294',
    bloodType: 'O+',
    allergies: [],
    complaint: '"خفقان متقطع عند بذل مجهود بسيط مع تعب عام منذ أسبوع."',
    vitals: vitals('116/74', '88', '36.8', '98'),
  },
  {
    id: 'APT-A17',
    queueCode: 'A-17',
    time: '11:40',
    period: 'ص',
    mrn: '5322',
    patientId: 'MRN-5310',
    patient: 'منصور فهد الشمري',
    age: 45,
    gender: 'ذكر',
    reason: 'متابعة آلام المفاصل',
    status: 'waiting',
    statusNote: 'انتظار (18 د)',
    priority: 4,
    clinicId: 'CL-402',
    phone: '0533319022',
    bloodType: 'A-',
    allergies: [],
    complaint: '"ألم في الركبة اليمنى يزداد عند المشي، دون تورم أو حمى."',
    vitals: vitals('124/80', '72', '36.6', '102'),
  },
  {
    id: 'APT-A14',
    queueCode: 'A-14',
    time: '09:30',
    period: 'ص',
    mrn: '6540',
    patientId: 'MRN-9201',
    patient: 'مريم أحمد السالم',
    age: 27,
    gender: 'أنثى',
    reason: 'مراجعة التهاب الحلق والمضاد',
    status: 'completed',
    priority: 5,
    clinicId: 'CL-402',
    phone: '0509876543',
    bloodType: 'O+',
    allergies: [],
    complaint: '"التهاب في الحلق مع سعال جاف، تمت المراجعة بعد تناول المضاد."',
    vitals: vitals('118/76', '78', '36.8', '96'),
  },
  {
    id: 'APT-A15',
    queueCode: 'A-15',
    time: '09:00',
    period: 'ص',
    mrn: '5891',
    patientId: 'MRN-7811',
    patient: 'فيصل عمر الشمري',
    age: 54,
    gender: 'ذكر',
    reason: 'فحص دوري شامل لضغط الدم',
    status: 'completed',
    priority: 6,
    clinicId: 'CL-402',
    phone: '0533344556',
    bloodType: 'B+',
    allergies: [],
    complaint: '"فحص دوري دون شكوى، مع متابعة قراءات الضغط المنزلية."',
    vitals: vitals('130/84', '76', '36.7', '108'),
  },
  {
    id: 'APT-A18',
    queueCode: 'A-18',
    time: '08:00',
    period: 'ص',
    mrn: '7719',
    patientId: 'MRN-8452',
    patient: 'عبدالله بن خالد العتيبي',
    age: 39,
    gender: 'ذكر',
    reason: 'كشف دوري قبل السفر',
    status: 'completed',
    priority: 7,
    clinicId: 'CL-402',
    phone: '0555123456',
    bloodType: 'A+',
    allergies: [],
    complaint: '"طلب شهادة لياقة وفحص عام قبل السفر."',
    vitals: vitals('120/78', '70', '36.5', '94'),
  },
  {
    id: 'APT-A01',
    queueCode: 'A-01',
    time: '08:15',
    period: 'ص',
    mrn: '6590',
    patientId: 'MRN-6923',
    patient: 'ريان محمد الدوسري',
    age: 33,
    gender: 'ذكر',
    reason: 'استشارة ألم أسفل الظهر',
    status: 'completed',
    priority: 8,
    clinicId: 'CL-402',
    phone: '0544455667',
    bloodType: 'B-',
    allergies: [],
    complaint: '"ألم في أسفل الظهر بعد جلسة رياضية، تحسن مع الراحة."',
    vitals: vitals('122/80', '68', '36.6', '101'),
  },
  {
    id: 'APT-A02',
    queueCode: 'A-02',
    time: '08:30',
    period: 'ص',
    mrn: '9411',
    patientId: 'MRN-5310',
    patient: 'فاطمة علي السبيعي',
    age: 36,
    gender: 'أنثى',
    reason: 'متابعة فقر الدم',
    status: 'completed',
    priority: 9,
    clinicId: 'CL-402',
    phone: '0566677889',
    bloodType: 'O-',
    allergies: [],
    complaint: '"مراجعة مستوى الهيموجلوبين بعد ثلاثة أشهر من العلاج."',
    vitals: vitals('114/72', '80', '36.9', '92'),
  },
  {
    id: 'APT-A03',
    queueCode: 'A-03',
    time: '08:45',
    period: 'ص',
    mrn: '8452',
    patientId: 'MRN-8452',
    patient: 'سارة محمد العتيبي',
    age: 29,
    gender: 'أنثى',
    reason: 'مراجعة نتائج الجلدية',
    status: 'completed',
    priority: 10,
    clinicId: 'CL-402',
    phone: '0552399104',
    bloodType: 'A+',
    allergies: [],
    complaint: '"مراجعة نتائج الفحص المخبري وخطة العلاج الموضعي."',
    vitals: vitals('118/76', '76', '36.8', '99'),
  },
  {
    id: 'APT-A04',
    queueCode: 'A-04',
    time: '09:15',
    period: 'ص',
    mrn: '7811',
    patientId: 'MRN-7811',
    patient: 'فيصل فهد الدوسري',
    age: 55,
    gender: 'ذكر',
    reason: 'مراجعة جرعات أدوية السكري',
    status: 'completed',
    priority: 11,
    clinicId: 'CL-402',
    phone: '0541103290',
    bloodType: 'B+',
    allergies: ['أسبرين (Aspirin)'],
    complaint: '"مراجعة الجرعات بعد قراءة السكر التراكمي الأخيرة."',
    vitals: vitals('126/82', '74', '36.7', '112'),
  },
  {
    id: 'APT-A05',
    queueCode: 'A-05',
    time: '09:45',
    period: 'ص',
    mrn: '6923',
    patientId: 'MRN-6923',
    patient: 'نورة خالد الشمري',
    age: 34,
    gender: 'أنثى',
    reason: 'فحص دوري شامل',
    status: 'completed',
    priority: 12,
    clinicId: 'CL-402',
    phone: '0567781294',
    bloodType: 'AB+',
    allergies: [],
    complaint: '"فحص دوري شامل دون أعراض مرضية."',
    vitals: vitals('116/74', '72', '36.6', '90'),
  },
  {
    id: 'APT-A06',
    queueCode: 'A-06',
    time: '10:05',
    period: 'ص',
    mrn: '5310',
    patientId: 'MRN-5310',
    patient: 'ماجد إبراهيم الغامدي',
    age: 48,
    gender: 'ذكر',
    reason: 'استشارة جلدية',
    status: 'completed',
    priority: 13,
    clinicId: 'CL-402',
    phone: '0533319022',
    bloodType: 'A-',
    allergies: [],
    complaint: '"جفاف بسيط في اليدين، تم وصف مرطب طبي."',
    vitals: vitals('120/78', '70', '36.5', '96'),
  },
  {
    id: 'APT-A07',
    queueCode: 'A-07',
    time: '10:10',
    period: 'ص',
    mrn: '8120',
    patientId: 'MRN-9201',
    patient: 'ناصر سالم الغامدي',
    age: 51,
    gender: 'ذكر',
    reason: 'متابعة دهون الدم',
    status: 'completed',
    priority: 14,
    clinicId: 'CL-402',
    phone: '0501234567',
    bloodType: 'O+',
    allergies: [],
    complaint: '"مراجعة نتائج الدهون ومناقشة النظام الغذائي."',
    vitals: vitals('128/80', '78', '36.8', '103'),
  },
  {
    id: 'APT-A08',
    queueCode: 'A-08',
    time: '10:15',
    period: 'ص',
    mrn: '7234',
    patientId: 'MRN-8452',
    patient: 'ليلى منصور الحربي',
    age: 41,
    gender: 'أنثى',
    reason: 'استشارة صداع متكرر',
    status: 'completed',
    priority: 15,
    clinicId: 'CL-402',
    phone: '0558765432',
    bloodType: 'A+',
    allergies: [],
    complaint: '"صداع متكرر أسبوعياً، نوقشت أسباب التوتر ونوم."',
    vitals: vitals('118/74', '76', '36.7', '97'),
  },
  {
    id: 'APT-A09',
    queueCode: 'A-09',
    time: '10:25',
    period: 'ص',
    mrn: '6641',
    patientId: 'MRN-6923',
    patient: 'سلطان عبدالعزيز الدوسري',
    age: 44,
    gender: 'ذكر',
    reason: 'فحص ضغط الدم',
    status: 'completed',
    priority: 16,
    clinicId: 'CL-402',
    phone: '0539876543',
    bloodType: 'B+',
    allergies: [],
    complaint: '"قياس ضغط الدم بشكل دوري والتأكد من انتظام الجرعة."',
    vitals: vitals('124/80', '74', '36.6', '100'),
  },
  {
    id: 'APT-A10',
    queueCode: 'A-10',
    time: '10:30',
    period: 'ص',
    mrn: '5580',
    patientId: 'MRN-5310',
    patient: 'هناء خالد العتيبي',
    age: 38,
    gender: 'أنثى',
    reason: 'متابعة بعد التهاب الجهاز التنفسي',
    status: 'completed',
    priority: 17,
    clinicId: 'CL-402',
    phone: '0561234987',
    bloodType: 'O+',
    allergies: [],
    complaint: '"متابعة بعد التهاب في الجهاز التنفسي والتأكد من التعافي."',
    vitals: vitals('116/72', '78', '36.8', '95'),
  },
]

export function canAccessClinic(doctor: Doctor, clinicId: string): boolean {
  return doctor.role === 'doctor' && doctor.authorizedClinics.includes(clinicId)
}

/**
 * Demo data layer. Replace the body with an authorized API call in production;
 * keep canAccessClinic on the server before any appointment data is returned.
 */
export function loadDoctorAppointments(doctor: Doctor): Promise<Appointment[]> {
  if (!canAccessClinic(doctor, clinic.id)) {
    return Promise.reject(new Error('غير مصرح بالوصول إلى بيانات هذه العيادة.'))
  }

  return new Promise((resolve) => {
    window.setTimeout(() => {
      resolve(appointments.filter((appointment) => appointment.clinicId === doctor.clinicId))
    }, 260)
  })
}

export function countByStatus(items: Appointment[]): Record<AppointmentStatus | 'all', number> {
  return {
    all: items.length,
    waiting: items.filter((item) => item.status === 'waiting').length,
    in_progress: items.filter((item) => item.status === 'in_progress').length,
    completed: items.filter((item) => item.status === 'completed').length,
  }
}

export function nextWaitingAppointment(items: Appointment[]): Appointment | undefined {
  return items
    .filter((item) => item.status === 'waiting')
    .sort((a, b) => a.priority - b.priority)[0]
}

export function minutesFromTime(time: string, period: 'ص' | 'م'): number {
  const [hours, minutes] = time.split(':').map(Number)
  const normalized = hours % 12 + (period === 'م' ? 12 : 0)
  return normalized * 60 + minutes
}
