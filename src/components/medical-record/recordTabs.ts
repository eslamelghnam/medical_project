import { Activity, FileText, FlaskConical, FolderOpen, LayoutList, Pill, ShieldAlert } from 'lucide-react'

export const recordTabs = [
  { id: 'overview', label: 'نظرة عامة', icon: Activity },
  { id: 'visits', label: 'الزيارات الطبية', icon: LayoutList },
  { id: 'diagnoses', label: 'التشخيصات', icon: FolderOpen },
  { id: 'prescriptions', label: 'الروشتات والأدوية', icon: Pill },
  { id: 'labs', label: 'الفحوصات والتحاليل', icon: FlaskConical },
  { id: 'allergies', label: 'الحساسية والأمراض المزمنة', icon: ShieldAlert },
  { id: 'documents', label: 'المستندات والتقارير', icon: FileText },
] as const

export type RecordTab = (typeof recordTabs)[number]['id']
