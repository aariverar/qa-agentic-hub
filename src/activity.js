export const initialActivity = { records: {}, meeting: null };

export function activityReducer(state, action) {
  switch (action.type) {
    case 'start':
      return {
        records: {
          ...state.records,
          [action.agent]: { status: 'working', received: action.received, delivered: null, startedAt: action.startedAt },
        },
        meeting: { profile: action.agent, participants: [action.agent] },
      };
    case 'success': {
      const record = state.records[action.agent];
      if (!record) return state;
      const sourceAgent = action.usedAnalystInput ? 'analyst' : action.usedDesignerInput ? 'designer' : null;
      const meeting = state.meeting?.profile === action.agent && sourceAgent
        ? { ...state.meeting, participants: [action.agent, sourceAgent] }
        : state.meeting;
      return {
        meeting,
        records: {
          ...state.records,
          [action.agent]: { ...record, status: 'completed', delivered: action.delivered },
        },
      };
    }
    case 'failure': {
      const record = state.records[action.agent];
      if (!record) return state;
      return {
        ...state,
        records: {
          ...state.records,
          [action.agent]: { ...record, status: action.cancelled ? 'cancelled' : 'failed', error: action.error },
        },
      };
    }
    case 'select':
      return state.meeting && state.meeting.profile !== action.agent
        ? { ...state, meeting: null }
        : state;
    case 'clearAgent': {
      const records = { ...state.records };
      delete records[action.agent];
      return {
        records,
        meeting: state.meeting?.profile === action.agent ? null : state.meeting,
      };
    }
    case 'clear':
      return initialActivity;
    default:
      return state;
  }
}
