import type { FastifyInstance } from 'fastify'
import type { AuthContext } from '../auth/context.js'
import { requireTenantPermission } from '../auth/guards.js'
import {
  addDiagnosisBodySchema,
  addNoteBodySchema,
  addPrescriptionItemBodySchema,
  allergyListQuerySchema,
  amendPrescriptionBodySchema,
  appointmentListQuerySchema,
  appointmentStatusBodySchema,
  changeLabOrderStatusBodySchema,
  changePatientStatusBodySchema,
  checkInBodySchema,
  contraindicationCheckBodySchema,
  createAllergyBodySchema,
  createAppointmentBodySchema,
  createDocumentBodySchema,
  createEncounterBodySchema,
  createLabOrderBodySchema,
  createLabResultBodySchema,
  createObservationBodySchema,
  createPatientBodySchema,
  createPrescriptionBodySchema,
  documentListQuerySchema,
  encounterListQuerySchema,
  labOrderListQuerySchema,
  labResultListQuerySchema,
  medicationListQuerySchema,
  observationListQuerySchema,
  patientListQuerySchema,
  prescriptionListQuerySchema,
  signBodySchema,
  updateAppointmentBodySchema,
  updateEncounterBodySchema,
  updatePatientBodySchema,
  verifyAllergyBodySchema,
  verifyLabResultBodySchema,
} from '../schemas/clinical.js'
import { idParamSchema } from '../schemas/tenant.js'
import { parseOrThrow } from '../schemas/validation.js'
import type { ClinicalService } from '../services/clinical.js'

export function createClinicalRoutes(context: AuthContext, service: ClinicalService) {
  const readPatients = { preHandler: requireTenantPermission(context, ['tenant.patients.read']) }
  const createPatients = { preHandler: requireTenantPermission(context, ['tenant.patients.create']) }
  const updatePatients = { preHandler: requireTenantPermission(context, ['tenant.patients.update']) }
  const readAppointments = { preHandler: requireTenantPermission(context, ['tenant.appointments.read']) }
  const createAppointments = { preHandler: requireTenantPermission(context, ['tenant.appointments.create']) }
  const updateAppointments = {
    preHandler: requireTenantPermission(context, ['tenant.appointments.update', 'tenant.queue.manage']),
  }
  const readEncounters = { preHandler: requireTenantPermission(context, ['tenant.encounters.read']) }
  const createEncounters = { preHandler: requireTenantPermission(context, ['tenant.encounters.create']) }
  const updateEncounters = { preHandler: requireTenantPermission(context, ['tenant.encounters.update']) }
  const signEncounters = { preHandler: requireTenantPermission(context, ['tenant.encounters.sign']) }
  const manageDiagnoses = { preHandler: requireTenantPermission(context, ['tenant.diagnoses.manage']) }
  const readPrescriptions = { preHandler: requireTenantPermission(context, ['tenant.prescriptions.read']) }
  const createPrescriptions = { preHandler: requireTenantPermission(context, ['tenant.prescriptions.create']) }
  const signPrescriptions = { preHandler: requireTenantPermission(context, ['tenant.prescriptions.sign']) }
  const checkPrescriptions = { preHandler: requireTenantPermission(context, ['tenant.prescriptions.check']) }
  const readLabs = { preHandler: requireTenantPermission(context, ['tenant.labs.read']) }
  const orderLabs = { preHandler: requireTenantPermission(context, ['tenant.labs.order']) }
  const recordLabs = { preHandler: requireTenantPermission(context, ['tenant.labs.record']) }
  const verifyLabs = { preHandler: requireTenantPermission(context, ['tenant.labs.verify']) }
  const manageAllergies = { preHandler: requireTenantPermission(context, ['tenant.allergies.manage']) }
  const verifyAllergies = { preHandler: requireTenantPermission(context, ['tenant.allergies.verify']) }
  const readObservations = {
    preHandler: requireTenantPermission(context, [
      'tenant.encounters.read',
      'tenant.vitals.record',
      'tenant.patients.read',
    ]),
  }
  const recordVitals = { preHandler: requireTenantPermission(context, ['tenant.vitals.record']) }

  return async (app: FastifyInstance): Promise<void> => {
    app.get('/tenant/patients', readPatients, async (request) =>
      service.listPatients(parseOrThrow(patientListQuerySchema, request.query), request),
    )
    app.post('/tenant/patients', createPatients, async (request, reply) => {
      reply.code(201)
      return service.createPatient(request, parseOrThrow(createPatientBodySchema, request.body))
    })
    app.get('/tenant/patients/:id', readPatients, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.getPatient(id, request)
    })
    app.patch('/tenant/patients/:id', updatePatients, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.updatePatient(request, id, parseOrThrow(updatePatientBodySchema, request.body))
    })
    app.post('/tenant/patients/:id/status', updatePatients, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.changePatientStatus(request, id, parseOrThrow(changePatientStatusBodySchema, request.body))
    })
    app.get('/tenant/patients/:id/timeline', readPatients, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.getPatientTimeline(request, id)
    })
    app.get('/tenant/patients/:id/record', readPatients, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.getPatientRecord(request, id)
    })

    app.get('/tenant/patients/:id/allergies', readPatients, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.listAllergies(request, id, parseOrThrow(allergyListQuerySchema, request.query))
    })
    app.post('/tenant/patients/:id/allergies', manageAllergies, async (request, reply) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      reply.code(201)
      return service.createAllergy(request, id, parseOrThrow(createAllergyBodySchema, request.body))
    })
    app.post('/tenant/allergies/:id/verify', verifyAllergies, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.verifyAllergy(request, id, parseOrThrow(verifyAllergyBodySchema, request.body))
    })
    app.get('/tenant/patients/:id/observations', readObservations, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.listObservations(request, id, parseOrThrow(observationListQuerySchema, request.query))
    })
    app.post('/tenant/observations', recordVitals, async (request, reply) => {
      reply.code(201)
      return service.createObservation(request, parseOrThrow(createObservationBodySchema, request.body))
    })
    app.get('/tenant/patients/:id/documents', readPatients, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.listDocuments(request, id, parseOrThrow(documentListQuerySchema, request.query))
    })
    app.post('/tenant/patients/:id/documents', updatePatients, async (request, reply) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      reply.code(201)
      return service.createDocument(request, id, parseOrThrow(createDocumentBodySchema, request.body))
    })

    app.get('/tenant/appointments', readAppointments, async (request) =>
      service.listAppointments(parseOrThrow(appointmentListQuerySchema, request.query), request),
    )
    app.get('/tenant/appointments/queue', readAppointments, async (request) =>
      service.listAppointments(parseOrThrow(appointmentListQuerySchema, request.query), request),
    )
    app.post('/tenant/appointments', createAppointments, async (request, reply) => {
      reply.code(201)
      return service.createAppointment(request, parseOrThrow(createAppointmentBodySchema, request.body))
    })
    app.get('/tenant/appointments/:id', readAppointments, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.getAppointment(id, request)
    })
    app.patch('/tenant/appointments/:id', updateAppointments, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.updateAppointment(request, id, parseOrThrow(updateAppointmentBodySchema, request.body))
    })
    app.post('/tenant/appointments/:id/status', updateAppointments, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.changeAppointmentStatus(request, id, parseOrThrow(appointmentStatusBodySchema, request.body))
    })
    app.post('/tenant/appointments/:id/check-in', updateAppointments, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.checkInAppointment(request, id, parseOrThrow(checkInBodySchema, request.body))
    })
    app.get('/tenant/appointments/:id/events', readAppointments, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.listAppointmentEvents(request, id)
    })

    app.get('/tenant/encounters', readEncounters, async (request) =>
      service.listEncounters(parseOrThrow(encounterListQuerySchema, request.query), request),
    )
    app.post('/tenant/encounters', createEncounters, async (request, reply) => {
      reply.code(201)
      return service.createEncounter(request, parseOrThrow(createEncounterBodySchema, request.body))
    })
    app.get('/tenant/encounters/:id', readEncounters, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.getEncounter(id, request)
    })
    app.patch('/tenant/encounters/:id/draft', updateEncounters, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.updateEncounterDraft(request, id, parseOrThrow(updateEncounterBodySchema, request.body))
    })
    app.post('/tenant/encounters/:id/sign', signEncounters, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.signEncounter(request, id, parseOrThrow(signBodySchema, request.body))
    })
    app.post('/tenant/encounters/:id/notes', createEncounters, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.addNote(request, id, parseOrThrow(addNoteBodySchema, request.body))
    })
    app.post('/tenant/encounters/:id/diagnoses', manageDiagnoses, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.addDiagnosis(request, id, parseOrThrow(addDiagnosisBodySchema, request.body))
    })

    app.get('/tenant/medications', readPrescriptions, async (request) =>
      service.listMedications(parseOrThrow(medicationListQuerySchema, request.query), request),
    )
    app.get('/tenant/prescriptions', readPrescriptions, async (request) =>
      service.listPrescriptions(parseOrThrow(prescriptionListQuerySchema, request.query), request),
    )
    app.post('/tenant/prescriptions', createPrescriptions, async (request, reply) => {
      reply.code(201)
      return service.createPrescription(request, parseOrThrow(createPrescriptionBodySchema, request.body))
    })
    app.get('/tenant/prescriptions/:id', readPrescriptions, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.getPrescription(id, request)
    })
    app.post('/tenant/prescriptions/:id/items', createPrescriptions, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.addPrescriptionItem(request, id, parseOrThrow(addPrescriptionItemBodySchema, request.body))
    })
    app.post('/tenant/prescriptions/:id/contraindication-checks', checkPrescriptions, async (request, reply) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      reply.code(201)
      return service.checkContraindication(request, id, parseOrThrow(contraindicationCheckBodySchema, request.body))
    })
    app.get('/tenant/prescriptions/:id/contraindication-checks', readPrescriptions, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.listContraindicationChecks(request, id)
    })
    app.post('/tenant/prescriptions/:id/sign', signPrescriptions, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.signPrescription(request, id, parseOrThrow(signBodySchema, request.body))
    })
    app.post('/tenant/prescriptions/:id/amend', createPrescriptions, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.amendPrescription(request, id, parseOrThrow(amendPrescriptionBodySchema, request.body))
    })

    app.get('/tenant/lab-orders', readLabs, async (request) =>
      service.listLabOrders(parseOrThrow(labOrderListQuerySchema, request.query), request),
    )
    app.post('/tenant/lab-orders', orderLabs, async (request, reply) => {
      reply.code(201)
      return service.createLabOrder(request, parseOrThrow(createLabOrderBodySchema, request.body))
    })
    app.get('/tenant/lab-orders/:id', readLabs, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.getLabOrder(id, request)
    })
    app.post('/tenant/lab-orders/:id/status', orderLabs, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.changeLabOrderStatus(request, id, parseOrThrow(changeLabOrderStatusBodySchema, request.body))
    })

    app.get('/tenant/lab-results', readLabs, async (request) =>
      service.listLabResults(parseOrThrow(labResultListQuerySchema, request.query), request),
    )
    app.post('/tenant/lab-results', recordLabs, async (request, reply) => {
      reply.code(201)
      return service.createLabResult(request, parseOrThrow(createLabResultBodySchema, request.body))
    })
    app.post('/tenant/lab-results/:id/verify', verifyLabs, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.verifyLabResult(request, id, parseOrThrow(verifyLabResultBodySchema, request.body))
    })
  }
}
