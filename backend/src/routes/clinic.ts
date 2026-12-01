import type { FastifyInstance } from 'fastify'
import type { AuthContext } from '../auth/context.js'
import { requireTenantPermission } from '../auth/guards.js'
import {
  activateStaffBodySchema,
  assignBodySchema,
  branchParamSchema,
  changeBranchStatusBodySchema,
  changeDepartmentStatusBodySchema,
  changeStaffStatusBodySchema,
  createBranchBodySchema,
  createDepartmentBodySchema,
  createDoctorBodySchema,
  createInvitationBodySchema,
  idParamSchema,
  permissionOverrideBodySchema,
  permissionOverrideParamSchema,
  removePermissionOverrideBodySchema,
  revokeStaffBodySchema,
  staffParamSchema,
  tenantListQuerySchema,
  updateBranchBodySchema,
  updateDepartmentBodySchema,
  updateDoctorBodySchema,
  updateSettingsBodySchema,
  updateStaffBodySchema,
} from '../schemas/tenant.js'
import { parseOrThrow } from '../schemas/validation.js'
import type { ClinicService } from '../services/clinic.js'

export function createClinicRoutes(context: AuthContext, service: ClinicService) {
  const viewSettings = { preHandler: requireTenantPermission(context, ['tenant.settings.view']) }
  const manageSettings = { preHandler: requireTenantPermission(context, ['tenant.settings.manage']) }
  const viewStaff = { preHandler: requireTenantPermission(context, ['tenant.staff.view']) }
  const manageStaff = { preHandler: requireTenantPermission(context, ['tenant.staff.manage']) }
  const viewDoctors = { preHandler: requireTenantPermission(context, ['tenant.doctors.view']) }
  const manageDoctors = { preHandler: requireTenantPermission(context, ['tenant.doctors.manage']) }
  const viewAudit = { preHandler: requireTenantPermission(context, ['tenant.audit.view']) }

  return async (app: FastifyInstance): Promise<void> => {
    app.get('/tenant/settings', viewSettings, async (request) => service.getSettings(request))
    app.patch('/tenant/settings', manageSettings, async (request) =>
      service.updateSettings(request, parseOrThrow(updateSettingsBodySchema, request.body)),
    )

    app.get('/tenant/branches', viewSettings, async (request) =>
      service.listBranches(parseOrThrow(tenantListQuerySchema, request.query), request),
    )
    app.post('/tenant/branches', manageSettings, async (request, reply) => {
      reply.code(201)
      return service.createBranch(request, parseOrThrow(createBranchBodySchema, request.body))
    })
    app.get('/tenant/branches/:id', viewSettings, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.getBranch(id, request)
    })
    app.patch('/tenant/branches/:id', manageSettings, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.updateBranch(request, id, parseOrThrow(updateBranchBodySchema, request.body))
    })
    app.post('/tenant/branches/:id/status', manageSettings, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.changeBranchStatus(
        request,
        id,
        parseOrThrow(changeBranchStatusBodySchema, request.body),
      )
    })
    app.post('/tenant/branches/:branchId/departments', manageSettings, async (request) => {
      const { branchId } = parseOrThrow(branchParamSchema, request.params)
      return service.assignDepartmentToBranch(
        request,
        branchId,
        parseOrThrow(assignBodySchema, request.body),
      )
    })
    app.post('/tenant/branches/:branchId/staff', manageSettings, async (request) => {
      const { branchId } = parseOrThrow(branchParamSchema, request.params)
      return service.assignStaffToBranch(request, branchId, parseOrThrow(assignBodySchema, request.body))
    })

    app.get('/tenant/departments', viewSettings, async (request) =>
      service.listDepartments(parseOrThrow(tenantListQuerySchema, request.query), request),
    )
    app.post('/tenant/departments', manageSettings, async (request, reply) => {
      reply.code(201)
      return service.createDepartment(request, parseOrThrow(createDepartmentBodySchema, request.body))
    })
    app.get('/tenant/departments/:id', viewSettings, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.getDepartment(id, request)
    })
    app.patch('/tenant/departments/:id', manageSettings, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.updateDepartment(request, id, parseOrThrow(updateDepartmentBodySchema, request.body))
    })
    app.post('/tenant/departments/:id/status', manageSettings, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.changeDepartmentStatus(
        request,
        id,
        parseOrThrow(changeDepartmentStatusBodySchema, request.body),
      )
    })

    app.post('/tenant/staff/invitations', manageStaff, async (request, reply) => {
      reply.code(201)
      return service.inviteStaff(request, parseOrThrow(createInvitationBodySchema, request.body))
    })
    app.post('/tenant/staff/invitations/activate', async (request, reply) =>
      service.activateStaff(request, reply, parseOrThrow(activateStaffBodySchema, request.body)),
    )
    app.get('/tenant/staff', viewStaff, async (request) =>
      service.listStaff(parseOrThrow(tenantListQuerySchema, request.query), request),
    )
    app.get('/tenant/staff/:membershipId', viewStaff, async (request) => {
      const { membershipId } = parseOrThrow(staffParamSchema, request.params)
      return service.getStaff(membershipId, request)
    })
    app.patch('/tenant/staff/:membershipId', manageStaff, async (request) => {
      const { membershipId } = parseOrThrow(staffParamSchema, request.params)
      return service.updateStaff(
        request,
        membershipId,
        parseOrThrow(updateStaffBodySchema, request.body),
      )
    })
    app.post('/tenant/staff/:membershipId/status', manageStaff, async (request) => {
      const { membershipId } = parseOrThrow(staffParamSchema, request.params)
      return service.changeStaffStatus(
        request,
        membershipId,
        parseOrThrow(changeStaffStatusBodySchema, request.body),
      )
    })
    app.post('/tenant/staff/:membershipId/revoke', manageStaff, async (request) => {
      const { membershipId } = parseOrThrow(staffParamSchema, request.params)
      return service.revokeStaff(request, membershipId, parseOrThrow(revokeStaffBodySchema, request.body))
    })

    app.get('/tenant/roles', viewStaff, async () => service.listRoles())
    app.get('/tenant/permissions', viewStaff, async () => service.listPermissions())
    app.post('/tenant/staff/:membershipId/permission-overrides', manageStaff, async (request) => {
      const { membershipId } = parseOrThrow(staffParamSchema, request.params)
      return service.addPermissionOverride(
        request,
        membershipId,
        parseOrThrow(permissionOverrideBodySchema, request.body),
      )
    })
    app.delete('/tenant/staff/:membershipId/permission-overrides/:permissionCode', manageStaff, async (request) => {
      const { membershipId, permissionCode } = parseOrThrow(permissionOverrideParamSchema, request.params)
      return service.removePermissionOverride(
        request,
        membershipId,
        permissionCode,
        parseOrThrow(removePermissionOverrideBodySchema, request.body),
      )
    })

    app.get('/tenant/doctors', viewDoctors, async (request) =>
      service.listDoctors(parseOrThrow(tenantListQuerySchema, request.query), request),
    )
    app.post('/tenant/doctors', manageDoctors, async (request, reply) => {
      reply.code(201)
      return service.createDoctor(request, parseOrThrow(createDoctorBodySchema, request.body))
    })
    app.get('/tenant/doctors/:id', viewDoctors, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.getDoctor(id, request)
    })
    app.patch('/tenant/doctors/:id', manageDoctors, async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params)
      return service.updateDoctor(request, id, parseOrThrow(updateDoctorBodySchema, request.body))
    })

    app.get('/tenant/audit', viewAudit, async (request) =>
      service.listAudit(parseOrThrow(tenantListQuerySchema, request.query), request),
    )
  }
}
