// Shapes of GET /fsm/definition and GET /requests/{id}/timeline (backend/api/fsm_schemas.py).

export interface FsmState {
  id: string;
  name: string;
  terminal: boolean;
}

export interface FsmTransition {
  from_state: string;
  to_state: string;
  condition: string;
  description: string;
}

export interface FsmDefinition {
  name: string;
  initial_state: string;
  states: FsmState[];
  transitions: FsmTransition[];
}

export interface FsmDefinitions {
  governance: FsmDefinition;
  recovery: FsmDefinition;
}

export interface TimelineStep {
  sequence: number;
  entry_type: string;
  timestamp: string;
  from_state: string | null;
  to_state: string | null;
  description: string;
}

export interface RequestTimeline {
  request_id: string;
  steps: TimelineStep[];
  current_state: string | null;
  finished: boolean;
  pending: boolean;
  final_decision: string | null;
}