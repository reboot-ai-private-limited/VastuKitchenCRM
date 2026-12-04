/** The only thing another module may import from `assistant/`. Tier 8 is the top of the graph: nothing imports it. */
export type AssistantPublicContract = Record<string, never>;
