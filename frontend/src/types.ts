export type TaskPriority = 'low' | 'medium' | 'high';
export type TaskStatus = 'todo' | 'doing' | 'done';
export type MeetingStatus = 'in_progress' | 'queued' | 'processing' | 'transcribing' | 'transcribed' | 'embedding' | 'analyzing' | 'completed' | 'failed';
export const isProcessingStatus = (status?: MeetingStatus | null) =>
  status === 'queued' || status === 'processing' || status === 'transcribing' ||
  status === 'transcribed' || status === 'embedding' || status === 'analyzing';

export interface TaskItem {
  id: string;
  meetingId?: string;
  title: string;
  assignee: {
    name: string;
    avatar: string;
    role: string;
  };
  dueDate: string;
  completed: boolean;
  timestamp: string;
  priority: TaskPriority;
  status: TaskStatus;
}

export interface DecisionItem {
  id: string;
  topic: string;
  outcome: string;
  timestamp: string;
}

export interface TranscriptLine {
  id: string;
  speaker: string;
  avatar: string;
  time: string;
  startTime: number;
  endTime: number;
  text: string;
  highlight?: boolean;
}

export interface Meeting {
  id: string;
  workspaceId: string;
  title: string;
  status: MeetingStatus;
  source?: 'upload' | 'live' | string;
  native_meeting_id?: string | null;
  date: string;
  duration: string;
  durationSeconds?: number | null;
  audioUrl?: string | null;
  failureReason?: string | null;
  participants: { name: string; avatar: string; role: string }[];
  summary: {
    overview: string;
    keyTakeaways: string[];
    nextSteps: string[];
  };
  tasks: TaskItem[];
  decisions: DecisionItem[];
  transcript: TranscriptLine[];
  sampleQuestions?: { question: string; answer: string; timestamp?: string }[];
}

export interface ApiWorkspace {
  current_role?: 'owner' | 'admin' | 'member';
  id: string;
  name: string;
  owner_id: string;
  created_at: string;
  is_demo?: boolean;
  plan_tier?: 'free' | 'startup' | 'pro' | string;
  subscription_status?: string;
  monthly_minutes_used?: number;
  monthly_minutes_limit?: number;
  max_members?: number;
  billing_cycle_reset_at?: string | null;
  invite_code?: string | null;
}

export interface ApiBotAuthStatus {
  workspace_id: string;
  email: string | null;
  state: 'idle' | 'pending' | 'connected' | 'failed';
  connected: boolean;
  connected_at?: string | null;
  detail?: string | null;
  can_manage: boolean;
  novnc_url?: string | null;
}

export interface ApiWorkspaceMember {
  user_id: string;
  role: 'owner' | 'admin' | 'member';
  name: string;
  email: string;
  avatar_url?: string | null;
}

export interface ApiAuthSession {
  user: {
    id?: string;
    name: string;
    email: string;
    avatar_url?: string | null;
  };
  clerk_id?: string | null;
  authenticated: boolean;
}

export interface ApiMeetingListItem {
  created_by?: string | null;
  id: string;
  title: string;
  status: MeetingStatus;
  source?: 'upload' | 'live' | string;
  native_meeting_id?: string | null;
  duration_seconds?: number | null;
  created_at: string;
  retry_count?: number;
  is_sample?: boolean;
  share_token?: string | null;
  participants: Array<{
    name: string;
    avatar_url?: string | null;
    role?: string | null;
  }>;
}

export interface ApiMeetingDetail extends ApiMeetingListItem {
  workspace_id: string;
  language_code?: string | null;
  language_name?: string | null;
  transcription_language?: string | null;
  display_script?: 'original' | 'romanized';
  capture_failure_reason?: string | null;
  audio_url?: string | null;
  failure_reason?: string | null;
  processing_updated_at?: string | null;
  retry_available?: boolean;
}

export interface ApiMeetingSummary {
  overview?: string | null;
  key_takeaways: string[];
  next_steps: string[];
  executive_sections?: Record<string, { text: string; speaker: string; timestamp: string; source_quote: string; source_segment_id: string }[]> | null;
  ai_model?: string | null;
  prompt_version?: string | null;
}

export interface ApiTranscriptSegment {
  id: string;
  speaker: string;
  start_time: number;
  end_time: number;
  text: string;
}

export interface ApiTask {
  assignee_id?: string | null;
  id: string;
  meeting_id: string;
  title: string;
  assignee_name?: string | null;
  due_date?: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  transcript_timestamp?: string | null;
  source_segment_id?: string | null;
  source_speaker?: string | null;
  source_quote?: string | null;
  ai_model?: string | null;
  created_at?: string;
}

export interface ApiDecision {
  id: string;
  meeting_id: string;
  topic: string;
  outcome: string;
  transcript_timestamp?: string | null;
  source_segment_id?: string | null;
  source_speaker?: string | null;
  source_quote?: string | null;
  ai_model?: string | null;
  created_at?: string;
}

export interface ApiChatMessage {
  id: string;
  user_id?: string | null;
  role: 'user' | 'assistant';
  content: string;
  cited_timestamp?: string | null;
  created_at: string;
}

export interface ApiNotification {
  id: string;
  user_id: string;
  type: string;
  message: string;
  meeting_id?: string | null;
  read: boolean;
  created_at: string;
}

export interface ApiSearchResult {
  type: 'meeting' | 'transcript' | 'task' | 'decision';
  meeting_id: string;
  meeting_title: string;
  snippet: string;
  speaker?: string | null;
  timestamp?: string | null;
}

export interface ApiSearchResponse {
  query: string;
  results: ApiSearchResult[];
}

export interface ApiSpeakerAirtimeItem {
  speaker: string;
  duration_seconds: number;
  percentage: number;
  turn_count: number;
}

export interface ApiWorkspaceAnalytics {
  workspace_id: string;
  total_meetings: number;
  completed_meetings: number;
  processing_meetings: number;
  queued_meetings: number;
  failed_meetings: number;
  total_speaking_seconds: number;
  total_speaking_hours: number;
  avg_meeting_duration_minutes: number;
  total_decisions: number;
  total_tasks: number;
  completed_tasks: number;
  in_progress_tasks: number;
  todo_tasks: number;
  task_completion_rate: number;
  speakers_distribution: ApiSpeakerAirtimeItem[];
}

export interface TechStackItem {
  name: string;
  role: string;
  iconName: string;
  color: string;
}

export interface FeatureCard {
  id: string;
  title: string;
  description: string;
  icon: string;
  badge?: string;
  colSpan?: string;
}

export interface ApiKnowledgeDocument {
  id: string;
  workspace_id: string;
  title: string;
  filename: string;
  file_type: 'pdf' | 'docx' | 'txt' | 'md' | string;
  file_size: number;
  status: 'uploading' | 'processing' | 'ready' | 'failed';
  failure_reason?: string | null;
  chunk_count: number;
  created_at: string;
  updated_at: string;
}

export interface ApiKnowledgeCitation {
  type: 'document' | 'meeting' | 'task' | 'decision';
  title: string;
  document_id?: string | null;
  meeting_id?: string | null;
  page_number?: number | null;
  timestamp?: string | null;
  speaker?: string | null;
  snippet: string;
}

export interface ApiKnowledgeChatResponse {
  answer: string;
  citations: ApiKnowledgeCitation[];
}

export interface ApiKnowledgeChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  time: string;
  citations?: ApiKnowledgeCitation[];
}

export interface ApiWorkspaceSearchResult {
  type: 'transcript' | 'meeting' | 'document' | 'task' | 'decision';
  meeting_id?: string | null;
  meeting_title?: string | null;
  document_id?: string | null;
  document_title?: string | null;
  page_number?: number | null;
  snippet: string;
  speaker?: string | null;
  timestamp?: string | null;
  created_at?: string | null;
}

