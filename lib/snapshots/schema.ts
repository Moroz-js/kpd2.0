export const SNAPSHOT_SCHEMA_VERSION = 2;
export { CASHFLOW_FORMULA_VERSION } from "./cashflow-projection.mjs";
export const SNAPSHOT_TIMEZONE = "Europe/Moscow";

export const SNAPSHOT_MODELS = [
  "User",
  "LoginRateLimit",
  "Executor",
  "Client",
  "Project",
  "ProjectWorkType",
  "ProjectExecutor",
  "BankAccount",
  "Currency",
  "Bank",
  "WorkType",
  "ExecutorWorkType",
  "Work",
  "Payment",
  "OtherExpense",
  "NumberCounter",
  "Order",
  "Charge",
  "BankOperation",
  "BankOperationCharge",
  "Counterparty",
  "CounterpartyRequisite",
  "CounterpartyAlias",
  "RecognitionRule",
  "SpendingPlanLine",
  "VacationEntry",
  "Task",
  "CashflowOpeningBalance",
  "CashflowManualBalance",
  "CashflowCellComment",
  "ActivityLog",
  "BankAccountReconciliation",
  "BankAccountReconciliationResult",
  "ProjectVerification",
  "ProjectVerificationResult",
] as const;

export type SnapshotModel = (typeof SNAPSHOT_MODELS)[number];
export type SnapshotRecord = Record<string, unknown>;

export const MODEL_DELEGATES: Record<SnapshotModel, string> = {
  User: "user",
  LoginRateLimit: "loginRateLimit",
  Executor: "executor",
  Client: "client",
  Project: "project",
  ProjectWorkType: "projectWorkType",
  ProjectExecutor: "projectExecutor",
  BankAccount: "bankAccount",
  Currency: "currency",
  Bank: "bank",
  WorkType: "workType",
  ExecutorWorkType: "executorWorkType",
  Work: "work",
  Payment: "payment",
  OtherExpense: "otherExpense",
  NumberCounter: "numberCounter",
  Order: "order",
  Charge: "charge",
  BankOperation: "bankOperation",
  BankOperationCharge: "bankOperationCharge",
  Counterparty: "counterparty",
  CounterpartyRequisite: "counterpartyRequisite",
  CounterpartyAlias: "counterpartyAlias",
  RecognitionRule: "recognitionRule",
  SpendingPlanLine: "spendingPlanLine",
  VacationEntry: "vacationEntry",
  Task: "task",
  CashflowOpeningBalance: "cashflowOpeningBalance",
  CashflowManualBalance: "cashflowManualBalance",
  CashflowCellComment: "cashflowCellComment",
  ActivityLog: "activityLog",
  BankAccountReconciliation: "bankAccountReconciliation",
  BankAccountReconciliationResult: "bankAccountReconciliationResult",
  ProjectVerification: "projectVerification",
  ProjectVerificationResult: "projectVerificationResult",
};

export const SECTION_MODELS: Record<string, SnapshotModel[]> = {
  cashflow: [
    "WorkType",
    "Project",
    "Client",
    "Executor",
    "Order",
    "Charge",
    "Work",
    "OtherExpense",
    "SpendingPlanLine",
    "CashflowOpeningBalance",
    "CashflowManualBalance",
    "BankAccountReconciliation",
    "BankAccountReconciliationResult",
  ],
  projects: ["Project", "Client", "User", "ProjectExecutor", "ProjectWorkType"],
  charges: ["Charge", "Order", "Project", "Client", "BankAccount"],
  orders: ["Order", "Project", "Client", "Charge"],
  "issued-works": ["Work", "OtherExpense", "Project", "Executor", "WorkType"],
  payouts: ["Payment", "OtherExpense", "Executor", "BankAccount"],
  "other-expenses": ["OtherExpense", "Project", "Executor", "WorkType", "BankAccount"],
  executors: [
    "Executor",
    "User",
    "ExecutorWorkType",
    "ProjectExecutor",
    "WorkType",
    "Project",
    "BankAccount",
  ],
  responsibles: ["User", "Executor", "Project"],
  clients: ["Client", "Project", "Order", "Charge"],
  "work-types": ["WorkType", "ExecutorWorkType", "ProjectWorkType"],
  banks: ["Bank"],
  "bank-accounts": ["BankAccount", "BankOperation", "BankAccountReconciliation", "BankAccountReconciliationResult"],
  "bank-transactions": [
    "BankOperation",
    "BankOperationCharge",
    "BankAccount",
    "Charge",
    "Project",
    "WorkType",
    "Counterparty",
    "RecognitionRule",
  ],
  counterparties: [
    "Counterparty",
    "CounterpartyRequisite",
    "CounterpartyAlias",
    "RecognitionRule",
    "Executor",
    "Client",
    "BankAccount",
    "Bank",
  ],
  tasks: ["Task", "Executor"],
  activity: ["ActivityLog", "User"],
  export: [...SNAPSHOT_MODELS],
};

export function sanitizeSnapshotRow(model: SnapshotModel, row: SnapshotRecord): SnapshotRecord {
  if (model !== "User") return row;
  return Object.fromEntries(
    Object.entries(row).filter(([key]) => key !== "password")
  );
}

export function snapshotModelKey(model: SnapshotModel): string {
  return `models/${model}.ndjson.gz`;
}
