import { useState } from 'react'
import type { Navigate } from '../appRoutes'
import { findPatientByMrn, type Patient, type PatientLab, type PatientMedication, type PatientVisit } from '../data/patients'
import type { Announce } from '../components/doctor/DashboardChrome'
import { AppShell } from '../components/layout/AppShell'
import { DiagnosesTable } from '../components/medical-record/DiagnosesTable'
import { DocumentsPanel } from '../components/medical-record/DocumentsPanel'
import { LabResultsTable } from '../components/medical-record/LabResultsTable'
import { LatestVisitSection } from '../components/medical-record/LatestVisitSection'
import { MedicalAlertsPanel } from '../components/medical-record/MedicalAlertsPanel'
import { MedicalRecordHeader } from '../components/medical-record/MedicalRecordHeader'
import { MedicalRecordTabs } from '../components/medical-record/MedicalRecordTabs'
import { MedicationsTable } from '../components/medical-record/MedicationsTable'
import { PatientIdentityCard } from '../components/medical-record/PatientIdentityCard'
import {
  AddVisitDialog,
  LabReportDialog,
  PatientEditDialog,
  VisitDetailDialog,
} from '../components/medical-record/RecordDialogs'
import { recordTabs, type RecordTab } from '../components/medical-record/recordTabs'
import { RecordSummaryCards } from '../components/medical-record/RecordSummaryCards'
import { VisitHistoryTable } from '../components/medical-record/VisitHistoryTable'
import { ExaminationSection } from '../components/patient/ExaminationSection'
import { LabsAndFollowupSection } from '../components/patient/LabsAndFollowupSection'
import { PrescriptionSection } from '../components/patient/PrescriptionSection'
import { RecordActionBar } from '../components/patient/RecordActionBar'
import { VitalsSection } from '../components/patient/VitalsSection'

type PatientRecordPageProps = {
  navigate?: Navigate
  patientMrn?: string
  patientName?: string
  appointmentId?: string
  appointmentCode?: string
  examinationContext?: string
}

type RecordState = {
  contextKey: string
  patient: Patient
  activeTab: RecordTab
  selectedVisit: PatientVisit | null
  selectedLab: PatientLab | null
  editingPatient: boolean
  addingVisit: boolean
}

function createRecordState(contextKey: string, mrn?: string, patientName?: string): RecordState {
  const basePatient = findPatientByMrn(mrn)
  const patient = patientName
    ? { ...basePatient, name: patientName, displayName: patientName }
    : basePatient

  return {
    contextKey,
    patient,
    activeTab: recordTabs[0].id,
    selectedVisit: null,
    selectedLab: null,
    editingPatient: false,
    addingVisit: false,
  }
}

export function PatientRecordPage({
  navigate,
  patientMrn,
  patientName,
  appointmentId,
  appointmentCode,
  examinationContext,
}: PatientRecordPageProps) {
  const contextKey = [patientMrn, patientName, appointmentId, appointmentCode, examinationContext].join('|')
  const [record, setRecord] = useState<RecordState>(() =>
    createRecordState(contextKey, patientMrn, patientName),
  )
  const [announcement, setAnnouncement] = useState('')

  const isCurrent = record.contextKey === contextKey
  const base = isCurrent ? record : createRecordState(contextKey, patientMrn, patientName)
  const { patient, activeTab, selectedVisit, selectedLab, editingPatient, addingVisit } = base

  const announce: Announce = (message) => setAnnouncement(message)
  const go: Navigate = (route, params) => navigate?.(route, params)
  const patch = (updates: Partial<RecordState>) =>
    setRecord({ ...base, contextKey, ...updates })

  const latestVisit = patient.visits[0]

  const printRecord = () => {
    announce('تم فتح نافذة طباعة السجل الطبي.')
    window.print()
  }

  const printMedication = (medication: PatientMedication) => {
    announce(`تم فتح نافذة طباعة روشتة ${medication.name}.`)
    window.print()
  }

  const addVisit = (visit: PatientVisit) => {
    patch({
      patient: {
        ...patient,
        visits: [visit, ...patient.visits],
        visitsCount: patient.visitsCount + 1,
        lastVisit: visit.date,
      },
      addingVisit: false,
      selectedVisit: visit,
      activeTab: 'visits',
    })
    announce(`تمت إضافة زيارة جديدة للمريض ${patient.name}.`)
  }

  const renderTab = () => {
    if (activeTab === 'visits') {
      return (
        <div className="flex w-full flex-col gap-4">
          <button
            type="button"
            onClick={() => patch({ addingVisit: true })}
            className="inline-flex w-fit items-center gap-1 rounded-sm bg-sky-950 px-3 py-1.5 text-xs font-semibold leading-4 text-white"
          >
            إضافة زيارة جديدة
          </button>
          <VisitHistoryTable visits={patient.visits} onView={(visit) => patch({ selectedVisit: visit })} />
        </div>
      )
    }

    if (activeTab === 'diagnoses') {
      return (
        <div className="grid w-full grid-cols-1 gap-4 xl:grid-cols-12">
          <div className="xl:col-span-7">
            <DiagnosesTable diagnoses={patient.diagnoses} />
          </div>
          <div className="xl:col-span-5">
            <ExaminationSection onAction={announce} />
          </div>
        </div>
      )
    }

    if (activeTab === 'prescriptions') {
      return (
        <div className="grid w-full grid-cols-1 gap-4 xl:grid-cols-12">
          <div className="xl:col-span-8">
            <MedicationsTable medications={patient.medications} onPrint={printMedication} />
          </div>
          <div className="xl:col-span-4">
            <PrescriptionSection onAction={announce} />
          </div>
        </div>
      )
    }

    if (activeTab === 'labs') {
      return (
        <div className="flex w-full flex-col gap-4">
          <LabResultsTable labs={patient.labs} onViewReport={(lab) => patch({ selectedLab: lab })} />
          <LabsAndFollowupSection onAction={announce} />
        </div>
      )
    }

    if (activeTab === 'allergies') {
      return <MedicalAlertsPanel patient={patient} />
    }

    if (activeTab === 'documents') {
      return <DocumentsPanel documents={patient.documents} onAction={announce} />
    }

    return (
      <div className="flex w-full flex-col gap-4">
        <PatientIdentityCard patient={patient} />
        <RecordSummaryCards patient={patient} />

        <div className="grid w-full grid-cols-1 gap-4 xl:grid-cols-12">
          <div className="xl:col-span-8">
            {latestVisit ? (
              <LatestVisitSection visit={latestVisit} onAction={announce} />
            ) : (
              <div className="rounded-lg bg-white p-3 text-right text-xs text-zinc-500">لا توجد زيارات مسجلة.</div>
            )}
          </div>
          <div className="xl:col-span-4">
            <MedicalAlertsPanel patient={patient} compact />
          </div>
        </div>

        <div className="grid w-full grid-cols-1 gap-4 xl:grid-cols-12">
          <div className="xl:col-span-7">
            <ExaminationSection onAction={announce} />
          </div>
          <div className="xl:col-span-5">
            <VitalsSection />
          </div>
        </div>
      </div>
    )
  }

  return (
    <AppShell
      active="record"
      navigate={go}
      onAction={announce}
      breadcrumb="السجل الطبي للمريض"
      contentClassName="bg-slate-50"
    >
      <div className="flex w-full flex-col gap-4 px-4 py-6 sm:px-6 lg:px-8 2xl:px-10">
        {appointmentId ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm bg-emerald-700/10 px-3 py-2 text-[11px] font-semibold leading-4 text-emerald-800">
            <span>
              سياق الكشف: الموعد {appointmentCode ?? appointmentId}
              {patientName ? ` — ${patientName}` : ''}
            </span>
            <span className="font-mono text-emerald-700">
              {examinationContext === 'examination' ? 'بدء التشخيص' : examinationContext === 'report' ? 'عرض التقرير' : 'فتح الملف الطبي'}
            </span>
          </div>
        ) : null}
        <MedicalRecordHeader
          patient={patient}
          onAction={announce}
          onEdit={() => patch({ editingPatient: true })}
          onPrint={printRecord}
          onAddVisit={() => patch({ addingVisit: true })}
          navigate={go}
        />
        <MedicalRecordTabs active={activeTab} onChange={(tab) => patch({ activeTab: tab })} />
        {renderTab()}
      </div>

      <RecordActionBar onAction={announce} />

      {selectedVisit ? (
        <VisitDetailDialog visit={selectedVisit} onClose={() => patch({ selectedVisit: null })} />
      ) : null}
      {selectedLab ? <LabReportDialog lab={selectedLab} onClose={() => patch({ selectedLab: null })} /> : null}
      {editingPatient ? (
        <PatientEditDialog
          patient={patient}
          onClose={() => patch({ editingPatient: false })}
          onSave={(updated) => {
            patch({ patient: updated, editingPatient: false })
            announce(`تم حفظ تعديلات بيانات المريض ${updated.name}.`)
          }}
        />
      ) : null}
      {addingVisit ? (
        <AddVisitDialog patient={patient} onClose={() => patch({ addingVisit: false })} onSubmit={addVisit} />
      ) : null}

      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>
    </AppShell>
  )
}
