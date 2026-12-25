import { filters, header, list, needed, pagination, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /hr/employees */
export const employeesParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
    departments: 'hr.units.departments',
    designations: 'hr.units.designations',
    create: 'hr.employees.new',
  }),
  tabs: tabs(),
  filters: filters({
    branch: wordless('hr.filter.branch'),
    department: wordless('hr.filter.department'),
    designation: wordless('hr.filter.designation'),
    status: wordless('hr.filter.status'),
    search: 'appDesigns.field.search',
  }),
  table: list({
    employee: needed('hr.col.employee'),
    branch: 'hr.col.branch',
    designation: 'hr.col.designation',
    phone: 'hr.col.phone',
    joined: 'hr.col.joined',
    gross_salary: 'hr.col.grossSalary',
    status: 'hr.col.status',
  }),
  pagination,
}
