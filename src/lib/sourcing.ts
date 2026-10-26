/** Single source of truth: the same pure sourcing rules the Edge Functions run (category forms, state machine, matching, allocation). */
export { DEFAULT_CATEGORY_SCHEMAS, getCategorySchema, visibleFields, validateCategoryAttributes, type CategorySchema, type SchemaField } from "@/shared/categorySchemas";
export { SOURCING_LABEL, SOURCING_TRANSITIONS, canTransition, type SourcingStatus } from "@/shared/sourcingStateMachine";
export { rankSourcers, nearestMarket, resolveRequestMarket, DEFAULT_SOURCER_WEIGHTS, SEED_MARKETS, type MarketRef, type SourcerCandidate, type SourcerServiceArea, type SourcerStats, type SourcingRequestFacts, type SourcerWeights } from "@/shared/sourcerMatching";
export { allocateSourcing } from "@/shared/allocation";
export { allocateSourcingSettlement, allocateSourcingRefund, allocateSourcingDispute } from "@/shared/sourcingSettlement";
