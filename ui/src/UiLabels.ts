type Translate = (ro: string, en: string) => string;
const roles: Record<string, [string, string]> = {
  Employee: ['Angajat', 'Employee'], Manager: ['Manager', 'Manager'],
  Finance: ['Financiar', 'Finance'], Admin: ['Administrator', 'Administrator'],
  Auditor: ['Auditor', 'Auditor'], FinanceReopen: ['Redeschidere financiară', 'Finance reopen'],
  OcrTrainer: ['OCR Trainer', 'OCR Trainer'],
};
export function roleLabel(role: string, t: Translate) {
  return roles[role] ? t(...roles[role]) : role;
}
