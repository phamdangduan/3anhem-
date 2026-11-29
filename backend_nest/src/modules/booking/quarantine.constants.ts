/**
 * Quarantine constants locked by MASTER_MIGRATION_PLAN_V3_3 Section E.4 & Section L.5.
 * Any booking matching a document in `quarantined_bookings` MUST reject ALL mutations with HTTP 422.
 */
export const LEGACY_ANOMALOUS_RECORD = 'LEGACY_ANOMALOUS_RECORD';

export const APPROVED_QUARANTINE_CODES = [
  'BK-PRBSKY-261031',
  'BK-T9DDEC-261031',
  'BK-YGHCRB-261031',
] as const;

export const APPROVED_QUARANTINE_BOOKING_IDS = [
  '01a191a5-f6b5-72eb-afc3-1f8b8895960e',
  '01a191ae-d24d-732c-8f8a-897ff9932ba9',
  '01a191b6-15db-7236-b084-523544c04ab3',
] as const;

/** Gate C1/C2 approved after verifying zero payment evidence on PG; list is now empty. */
export const PENDING_GATE_C_ANOMALY_CODES = [] as const;
