/** Single source of truth: the same pure contract rules the Edge Functions run (inspection agreement, receipt
 *  decision, fee share, multi-party allocation). Re-exported so the UI and demo store can never drift from the server. */
export {
  isInspectionActive, recordInspectionAgreement, withdrawInspectionAgreement, contractSettlementClause, decideOnReceipt,
  canRaiseDispute, evaluateRelease, INSPECTION_HOURS, isWindowOpen, type InspectionAgreement, type ReleaseReason,
} from "@/shared/inspection";
export { allocateContract } from "@/shared/allocation";
export { feeShares, feeShareStatus, assertFeeShareSettled } from "@/shared/feeShare";
export { SELECTION_MODES, planSelection, afterBuyerDecision, canReassign, type SelectionMode } from "@/shared/deliverySelection";
