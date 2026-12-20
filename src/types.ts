export type TicketStatus = 'open' | 'waiting_agent' | 'resolved';
export type SenderRole = 'customer' | 'bot' | 'agent';

export interface FlowButton {
  label: string;
  nextFlowKey: string;
}

export interface BotFlow {
  id: string;
  flowKey: string;
  title: string;
  message: string;
  buttons: FlowButton[];
  escalateToAgent: boolean;
  order: number;
}

export interface DeskSettings {
  brandName: string;
  welcomeTitle: string;
  welcomeSubtitle: string;
  cardGreeting: string;
  replyEstimate: string;
  onlineAgentCount: number;
}

export type CurrentPasswordMatch = 'matched' | 'mismatch' | 'first_time';

export interface ChatSession {
  id: string;
  shortCode: string;
  gameId: string;
  status: TicketStatus;
  category: string;
  createdAt: number;
  updatedAt: number;
  awaitingResetForm?: boolean;
  resetCompleted?: boolean;
  approvalStatus?: 'none' | 'pending' | 'approved' | 'rejected';
  approvalNote?: string;
  currentPasswordMatch?: CurrentPasswordMatch;
  rating?: number;
  ratingFeedback?: string;
}

export interface ChatMessage {
  id: string;
  sessionId: string;
  senderRole: SenderRole;
  senderName: string;
  text: string;
  isButton: boolean;
  buttonPayload?: string;
  quickReplyFlowKey?: string;
  attachmentName?: string;
  createdAt: number;
}

export interface FormSubmissionRecord {
  shortCode: string;
  submittedAt: number;
  username: string;
  walletName: string;
  email: string;
  otpVerified: boolean;
  approvalStatus: 'pending' | 'approved' | 'rejected';
  currentPasswordMatch?: CurrentPasswordMatch;
}
