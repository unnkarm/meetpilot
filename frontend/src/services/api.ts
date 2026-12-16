import useSWR from 'swr';
import { ensurePolicyAcceptance, requiresPolicyAcceptance } from './legalConsent';
import {
  ApiAuthSession,
  ApiBotAuthStatus,
  ApiChatMessage,
  ApiDecision,
  ApiMeetingDetail,
  ApiMeetingListItem,
  ApiMeetingSummary,
  ApiNotification,
  ApiSearchResponse,
  ApiTask,
  ApiTranscriptSegment,
  ApiWorkspace,
  ApiWorkspaceMember,
  ApiWorkspaceAnalytics,
  ApiKnowledgeDocument,
  ApiKnowledgeChatResponse,
  ApiWorkspaceSearchResult,
  TaskPriority,
  TaskStatus,
  isProcessingStatus,
} from '../types';

const API_BASE_URL = import.meta.env?.VITE_API_BASE_URL || 'http://localhost:8000';

let globalClerkUser: { email?: string; name?: string; avatar?: string } | null = null;

export function setClerkUserContext(userCtx: { email?: string; name?: string; avatar?: string } | null) {
  globalClerkUser = userCtx;
}

export async function apiFetch<T>(
  endpoint: string,
  options: RequestInit = {},
  getToken?: () => Promise<string | null>
): Promise<T> {
  if (requiresPolicyAcceptance(endpoint, options.method)) await ensurePolicyAcceptance();
  const headers = new Headers(options.headers || {});

  if (getToken) {
    try {
      const token = await getToken();
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
    } catch (err) {
      console.warn('Failed to retrieve Clerk session token:', err);
    }
  }

  if (globalClerkUser) {
    if (globalClerkUser.email) headers.set('X-User-Email', globalClerkUser.email);
    if (globalClerkUser.name) headers.set('X-User-Name', globalClerkUser.name);
    if (globalClerkUser.avatar) headers.set('X-User-Avatar', globalClerkUser.avatar);
  }

  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  const url = endpoint.startsWith('http') ? endpoint : `${API_BASE_URL}${endpoint}`;

  const response = await fetch(url, {
    ...options,
    headers,
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({ detail: response.statusText }));
    throw new Error(errorData.detail || `API Request Failed with status ${response.status}`);
  }

  if (response.status === 204) {
    return {} as T;
  }

  return response.json();
}

export function getAudioStreamUrl(meetingId: string): string {
  return `${API_BASE_URL}/api/v1/meetings/${meetingId}/audio`;
}

// SWR Fetcher with Token Injection
export const createTokenFetcher = (getToken?: () => Promise<string | null>) => {
  return async <T>(url: string): Promise<T> => {
    return apiFetch<T>(url, {}, getToken);
  };
};

// Typed SWR Hooks for MeetPilot AI

export function useAuthMe(getToken?: () => Promise<string | null>) {
  return useSWR<ApiAuthSession>(
    '/api/v1/auth/me',
    createTokenFetcher(getToken),
    { revalidateOnFocus: false, shouldRetryOnError: false }
  );
}

export function useWorkspaces(getToken?: () => Promise<string | null>) {
  return useSWR<ApiWorkspace[]>(
    '/api/v1/workspaces',
    createTokenFetcher(getToken),
    { revalidateOnFocus: true, refreshInterval: 15000 }
  );
}

export function useWorkspaceMembers(workspaceId?: string | null, getToken?: () => Promise<string | null>) {
  return useSWR<ApiWorkspaceMember[]>(
    workspaceId ? `/api/v1/workspaces/${workspaceId}/members` : null,
    createTokenFetcher(getToken),
    { revalidateOnFocus: false }
  );
}

export function useWorkspaceAnalytics(workspaceId?: string | null, getToken?: () => Promise<string | null>) {
  return useSWR<ApiWorkspaceAnalytics>(
    workspaceId ? `/api/v1/workspaces/${workspaceId}/analytics` : null,
    createTokenFetcher(getToken),
    { revalidateOnFocus: true, refreshInterval: 10000 }
  );
}

export function useMeetings(workspaceId?: string | null, getToken?: () => Promise<string | null>) {
  return useSWR<ApiMeetingListItem[]>(
    workspaceId ? `/api/v1/meetings?workspace_id=${workspaceId}` : null,
    createTokenFetcher(getToken),
    { revalidateOnFocus: true, refreshInterval: 5000 }
  );
}

export function useMeetingDetail(meetingId?: string | null, getToken?: () => Promise<string | null>) {
  return useSWR<ApiMeetingDetail>(
    meetingId && meetingId !== 'empty' ? `/api/v1/meetings/${meetingId}` : null,
    createTokenFetcher(getToken),
    {
      refreshInterval: (latestData) => {
        // Poll every 3 seconds if meeting is in_progress, queued or processing
        if (
          latestData?.status === 'in_progress' ||
          isProcessingStatus(latestData?.status)
        ) {
          return 3000;
        }
        return 0;
      },
    }
  );
}

export function useMeetingSummary(meetingId?: string | null, isProcessing = false, getToken?: () => Promise<string | null>) {
  return useSWR<ApiMeetingSummary>(
    meetingId && meetingId !== 'empty' && !isProcessing ? `/api/v1/meetings/${meetingId}/summary` : null,
    createTokenFetcher(getToken),
    { shouldRetryOnError: false }
  );
}

export function useMeetingTranscript(meetingId?: string | null, isProcessing = false, getToken?: () => Promise<string | null>) {
  return useSWR<ApiTranscriptSegment[]>(
    meetingId && meetingId !== 'empty' && !isProcessing ? `/api/v1/meetings/${meetingId}/transcript` : null,
    createTokenFetcher(getToken),
    {
      refreshInterval: 2500,
      shouldRetryOnError: false,
    }
  );
}

export function useMeetingDecisions(meetingId?: string | null, isProcessing = false, getToken?: () => Promise<string | null>) {
  return useSWR<ApiDecision[]>(
    meetingId && meetingId !== 'empty' && !isProcessing ? `/api/v1/meetings/${meetingId}/decisions` : null,
    createTokenFetcher(getToken),
    { shouldRetryOnError: false }
  );
}

export function useMeetingTasks(meetingId?: string | null, isProcessing = false, getToken?: () => Promise<string | null>) {
  return useSWR<ApiTask[]>(
    meetingId && meetingId !== 'empty' && !isProcessing ? `/api/v1/meetings/${meetingId}/tasks` : null,
    createTokenFetcher(getToken),
    { shouldRetryOnError: false }
  );
}

export function useWorkspaceTasks(workspaceId?: string | null, getToken?: () => Promise<string | null>) {
  return useSWR<ApiTask[]>(
    workspaceId ? `/api/v1/tasks?workspace_id=${workspaceId}` : null,
    createTokenFetcher(getToken),
    { revalidateOnFocus: true }
  );
}

export function useMeetingChat(meetingId?: string | null, getToken?: () => Promise<string | null>) {
  return useSWR<ApiChatMessage[]>(
    meetingId && meetingId !== 'empty' ? `/api/v1/meetings/${meetingId}/chat` : null,
    createTokenFetcher(getToken),
    { revalidateOnFocus: false }
  );
}

export function useWorkspaceIntegrations(workspaceId?: string | null, getToken?: () => Promise<string | null>) {
  return useSWR<WorkspaceIntegrationItem[]>(
    workspaceId ? `/api/v1/integrations/workspace/${workspaceId}` : null,
    createTokenFetcher(getToken),
    { revalidateOnFocus: true }
  );
}


export function useNotifications(getToken?: () => Promise<string | null>) {
  return useSWR<ApiNotification[]>(
    '/api/v1/users/notifications',
    createTokenFetcher(getToken),
    { refreshInterval: 15000 }
  );
}

export function useSearch(query: string, workspaceId?: string | null, getToken?: () => Promise<string | null>) {
  const trimmed = query.trim();
  return useSWR<ApiSearchResponse>(
    trimmed && workspaceId ? `/api/v1/search?q=${encodeURIComponent(trimmed)}&workspace_id=${workspaceId}` : null,
    createTokenFetcher(getToken),
    { dedupingInterval: 300 }
  );
}

// Mutation Operations

export async function uploadMeetingAudio(
  workspaceId: string,
  title: string,
  file: File,
  getToken?: () => Promise<string | null>,
  language = 'en',
  displayScript: 'original' | 'romanized' = language === 'hi' || language === 'bn' ? 'romanized' : 'original'
): Promise<{ id: string; title: string; status: string }> {
  const formData = new FormData();
  formData.append('workspace_id', workspaceId);
  formData.append('title', title);
  formData.append('file', file);
  formData.append('transcription_language', language);
  formData.append('display_script', displayScript);

  return apiFetch<{ id: string; title: string; status: string }>(
    '/api/v1/meetings/upload',
    {
      method: 'POST',
      body: formData,
    },
    getToken
  );
}

export async function createWorkspaceApi(
  name: string,
  getToken?: () => Promise<string | null>
): Promise<ApiWorkspace> {
  return apiFetch<ApiWorkspace>(
    '/api/v1/workspaces',
    {
      method: 'POST',
      body: JSON.stringify({ name }),
    },
    getToken
  );
}

export async function createDemoWorkspaceApi(getToken?: () => Promise<string | null>): Promise<ApiWorkspace> {
  return apiFetch<ApiWorkspace>('/api/v1/workspaces/demo', { method: 'POST' }, getToken);
}

export async function inviteWorkspaceMemberApi(
  workspaceId: string,
  email: string,
  role: 'owner' | 'admin' | 'member' = 'member',
  getToken?: () => Promise<string | null>
): Promise<ApiWorkspaceMember> {
  return apiFetch<ApiWorkspaceMember>(
    `/api/v1/workspaces/${workspaceId}/invite`,
    {
      method: 'POST',
      body: JSON.stringify({ email, role }),
    },
    getToken
  );
}

export async function updateWorkspaceApi(
  workspaceId: string,
  payload: { name: string },
  getToken?: () => Promise<string | null>
): Promise<ApiWorkspace> {
  return apiFetch<ApiWorkspace>(
    `/api/v1/workspaces/${workspaceId}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    getToken
  );
}

export async function removeWorkspaceMemberApi(
  workspaceId: string,
  userId: string,
  getToken?: () => Promise<string | null>
): Promise<void> {
  return apiFetch<void>(
    `/api/v1/workspaces/${workspaceId}/members/${userId}`,
    {
      method: 'DELETE',
    },
    getToken
  );
}

export async function updateTaskApi(
  taskId: string,
  updates: {
    status?: TaskStatus;
    priority?: TaskPriority;
    title?: string;
    due_date?: string | null;
    assignee_name?: string | null;
    assignee_id?: string | null;
  },
  getToken?: () => Promise<string | null>
): Promise<ApiTask> {
  if (updates.assignee_name && /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(updates.assignee_name)) {
    updates = { ...updates, assignee_id: updates.assignee_name };
    delete updates.assignee_name;
  }
  return apiFetch<ApiTask>(
    `/api/v1/tasks/${taskId}`,
    {
      method: 'PATCH',
      body: JSON.stringify(updates),
    },
    getToken
  );
}

export async function createTaskApi(
  taskData: {
    title: string;
    workspace_id?: string;
    meeting_id?: string;
    assignee_name?: string;
    assignee_id?: string;
    due_date?: string;
    priority?: TaskPriority;
    status?: TaskStatus;
  },
  getToken?: () => Promise<string | null>
): Promise<ApiTask> {
  if (taskData.assignee_name && /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(taskData.assignee_name)) {
    taskData = { ...taskData, assignee_id: taskData.assignee_name };
    delete taskData.assignee_name;
  }
  return apiFetch<ApiTask>(
    '/api/v1/tasks',
    {
      method: 'POST',
      body: JSON.stringify(taskData),
    },
    getToken
  );
}

export async function sendChatMessageApi(
  meetingId: string,
  question: string,
  getToken?: () => Promise<string | null>
): Promise<{ answer: string; cited_timestamp: string | null }> {
  return apiFetch<{ answer: string; cited_timestamp: string | null }>(
    `/api/v1/meetings/${meetingId}/chat`,
    {
      method: 'POST',
      body: JSON.stringify({ question }),
    },
    getToken
  );
}

export async function deleteMeetingApi(
  meetingId: string,
  getToken?: () => Promise<string | null>
): Promise<void> {
  await apiFetch<void>(
    `/api/v1/meetings/${meetingId}`,
    {
      method: 'DELETE',
    },
    getToken
  );
}

export async function updateMeetingApi(
  meetingId: string,
  updates: { title?: string },
  getToken?: () => Promise<string | null>
): Promise<ApiMeetingDetail> {
  return apiFetch<ApiMeetingDetail>(
    `/api/v1/meetings/${meetingId}`,
    {
      method: 'PATCH',
      body: JSON.stringify(updates),
    },
    getToken
  );
}

export async function updateMeetingSummaryApi(
  meetingId: string,
  updates: { overview?: string; key_takeaways?: string[]; next_steps?: string[] },
  getToken?: () => Promise<string | null>
): Promise<ApiMeetingSummary> {
  return apiFetch<ApiMeetingSummary>(`/api/v1/meetings/${meetingId}/summary`,
    { method: 'PATCH', body: JSON.stringify(updates) }, getToken);
}

export async function updateDecisionApi(
  meetingId: string,
  decisionId: string,
  updates: { topic?: string; outcome?: string },
  getToken?: () => Promise<string | null>
): Promise<ApiDecision> {
  return apiFetch<ApiDecision>(`/api/v1/meetings/${meetingId}/decisions/${decisionId}`,
    { method: 'PATCH', body: JSON.stringify(updates) }, getToken);
}

export async function deleteDecisionApi(
  meetingId: string,
  decisionId: string,
  getToken?: () => Promise<string | null>
): Promise<void> {
  await apiFetch<void>(`/api/v1/meetings/${meetingId}/decisions/${decisionId}`,
    { method: 'DELETE' }, getToken);
}

export async function deleteTaskApi(
  taskId: string,
  getToken?: () => Promise<string | null>
): Promise<void> {
  await apiFetch<void>(
    `/api/v1/tasks/${taskId}`,
    {
      method: 'DELETE',
    },
    getToken
  );
}

export async function retryMeetingApi(
  meetingId: string,
  getToken?: () => Promise<string | null>
): Promise<{ id: string; title: string; status: string }> {

  return apiFetch<{ id: string; title: string; status: string }>(
    `/api/v1/meetings/${meetingId}/retry`,
    {
      method: 'POST',
    },
    getToken
  );
}


export async function deleteWorkspaceApi(
  workspaceId: string,
  getToken?: () => Promise<string | null>
): Promise<void> {
  await apiFetch<void>(
    `/api/v1/workspaces/${workspaceId}`,
    {
      method: 'DELETE',
    },
    getToken
  );
}

// --- Phase C: Third-Party Integrations API ---

export interface WorkspaceIntegrationItem {
  provider: string;
  is_connected: boolean;
  masked_identifier: string | null;
  updated_at: string | null;
}

export interface ZoomCloudRecording {
  id: string;
  topic: string;
  start_time: string;
  duration: number;
  download_url: string;
  file_type: string;
  file_size?: number;
}

export async function fetchWorkspaceIntegrationsApi(
  workspaceId: string,
  getToken?: () => Promise<string | null>
): Promise<WorkspaceIntegrationItem[]> {
  return apiFetch<WorkspaceIntegrationItem[]>(
    `/api/v1/integrations/workspace/${workspaceId}`,
    {},
    getToken
  );
}

export async function setupDiscordWebhookApi(
  workspaceId: string,
  webhookUrl: string,
  getToken?: () => Promise<string | null>
): Promise<WorkspaceIntegrationItem> {
  return apiFetch<WorkspaceIntegrationItem>(
    `/api/v1/integrations/workspace/${workspaceId}/discord`,
    {
      method: 'POST',
      body: JSON.stringify({ webhook_url: webhookUrl }),
    },
    getToken
  );
}

export async function disconnectIntegrationApi(
  workspaceId: string,
  provider: string,
  getToken?: () => Promise<string | null>
): Promise<void> {
  await apiFetch<void>(
    `/api/v1/integrations/workspace/${workspaceId}/${provider}`,
    {
      method: 'DELETE',
    },
    getToken
  );
}

export async function getGoogleAuthUrlApi(
  workspaceId: string,
  getToken?: () => Promise<string | null>
): Promise<{ url: string }> {
  return apiFetch<{ url: string }>(
    `/api/v1/integrations/google/auth-url?workspace_id=${workspaceId}`,
    {},
    getToken
  );
}

export async function exchangeGoogleOAuthApi(
  workspaceId: string,
  code: string,
  getToken?: () => Promise<string | null>
): Promise<WorkspaceIntegrationItem> {
  return apiFetch<WorkspaceIntegrationItem>(
    `/api/v1/integrations/google/callback`,
    {
      method: 'POST',
      body: JSON.stringify({ workspace_id: workspaceId, code }),
    },
    getToken
  );
}

export async function getZoomAuthUrlApi(
  workspaceId: string,
  getToken?: () => Promise<string | null>
): Promise<{ url: string }> {
  return apiFetch<{ url: string }>(
    `/api/v1/integrations/zoom/auth-url?workspace_id=${workspaceId}`,
    {},
    getToken
  );
}

export async function exchangeZoomOAuthApi(
  workspaceId: string,
  code: string,
  getToken?: () => Promise<string | null>
): Promise<WorkspaceIntegrationItem> {
  return apiFetch<WorkspaceIntegrationItem>(
    `/api/v1/integrations/zoom/callback`,
    {
      method: 'POST',
      body: JSON.stringify({ workspace_id: workspaceId, code }),
    },
    getToken
  );
}

export async function fetchZoomRecordingsApi(
  workspaceId: string,
  getToken?: () => Promise<string | null>
): Promise<ZoomCloudRecording[]> {
  return apiFetch<ZoomCloudRecording[]>(
    `/api/v1/integrations/workspace/${workspaceId}/zoom/recordings`,
    {},
    getToken
  );
}

export async function importZoomRecordingApi(
  workspaceId: string,
  topic: string,
  downloadUrl: string,
  fileType: string = 'M4A',
  getToken?: () => Promise<string | null>
): Promise<{ id: string; title: string; status: string; message: string }> {
  return apiFetch<{ id: string; title: string; status: string; message: string }>(
    `/api/v1/integrations/workspace/${workspaceId}/zoom/import`,
    {
      method: 'POST',
      body: JSON.stringify({
        topic,
        download_url: downloadUrl,
        file_type: fileType,
      }),
    },
    getToken
  );
}

export async function startLiveMeeting(
  workspaceId: string,
  meetingUrl: string,
  title?: string,
  getToken?: () => Promise<string | null>,
  language = 'en',
  displayScript: 'original' | 'romanized' = language === 'hi' || language === 'bn' ? 'romanized' : 'original'
): Promise<ApiMeetingDetail> {
  return apiFetch<ApiMeetingDetail>(
    '/api/v1/meetings/live/start',
    {
      method: 'POST',
      body: JSON.stringify({
        workspace_id: workspaceId,
        meeting_url: meetingUrl,
        title: title || undefined,
        transcription_language: language,
        display_script: displayScript,
      }),
    },
    getToken
  );
}

export function updateMeetingDisplayScript(meetingId: string, displayScript: 'original' | 'romanized', getToken?: () => Promise<string | null>) {
  return apiFetch<ApiMeetingDetail>(`/api/v1/meetings/${meetingId}`,
    { method: 'PATCH', body: JSON.stringify({ display_script: displayScript }) }, getToken);
}

export async function stopLiveMeeting(
  meetingId: string,
  getToken?: () => Promise<string | null>
): Promise<ApiMeetingDetail> {
  return apiFetch<ApiMeetingDetail>(
    `/api/v1/meetings/live/${meetingId}/stop`,
    {
      method: 'POST',
    },
    getToken
  );
}

// --- Workspace Bot Google Account ---

export function useWorkspaceBotAuth(
  workspaceId: string | null,
  getToken?: () => Promise<string | null>
) {
  return useSWR<ApiBotAuthStatus>(
    workspaceId ? `/api/v1/workspaces/${workspaceId}/bot-auth` : null,
    (url: string) => apiFetch<ApiBotAuthStatus>(url, {}, getToken),
    {
      refreshInterval: (latest) => (latest?.state === 'pending' ? 2000 : 0),
      revalidateOnFocus: true,
    }
  );
}

export async function startWorkspaceBotAuthApi(
  workspaceId: string,
  email: string,
  getToken?: () => Promise<string | null>
): Promise<ApiBotAuthStatus> {
  return apiFetch<ApiBotAuthStatus>(
    `/api/v1/workspaces/${workspaceId}/bot-auth/start`,
    { method: 'POST', body: JSON.stringify({ email }) },
    getToken
  );
}

export async function cancelWorkspaceBotAuthApi(
  workspaceId: string,
  getToken?: () => Promise<string | null>
): Promise<ApiBotAuthStatus> {
  return apiFetch<ApiBotAuthStatus>(
    `/api/v1/workspaces/${workspaceId}/bot-auth/cancel`,
    { method: 'POST' },
    getToken
  );
}

export async function disconnectWorkspaceBotAuthApi(
  workspaceId: string,
  getToken?: () => Promise<string | null>
): Promise<ApiBotAuthStatus> {
  return apiFetch<ApiBotAuthStatus>(
    `/api/v1/workspaces/${workspaceId}/bot-auth`,
    { method: 'DELETE' },
    getToken
  );
}

// --- Workspace Document Knowledge Base ---

export function useWorkspaceDocuments(
  workspaceId: string | null,
  getToken?: () => Promise<string | null>
) {
  return useSWR<ApiKnowledgeDocument[]>(
    workspaceId ? `/api/v1/documents?workspace_id=${workspaceId}` : null,
    (url: string) => apiFetch<ApiKnowledgeDocument[]>(url, {}, getToken),
    {
      refreshInterval: 5000,
      revalidateOnFocus: true,
      dedupingInterval: 2000,
    }
  );
}

export async function uploadDocumentApi(
  workspaceId: string,
  file: File,
  getToken?: () => Promise<string | null>
): Promise<{ document: ApiKnowledgeDocument; message: string }> {
  const formData = new FormData();
  formData.append('workspace_id', workspaceId);
  formData.append('file', file);

  const headers = new Headers();
  if (getToken) {
    try {
      const token = await getToken();
      if (token) headers.set('Authorization', `Bearer ${token}`);
    } catch (err) {
      console.warn('Failed to retrieve Clerk token for upload:', err);
    }
  }

  const response = await fetch(`${API_BASE_URL}/api/v1/documents/upload`, {
    method: 'POST',
    headers,
    body: formData,
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({ detail: 'Upload failed' }));
    throw new Error(errorData.detail || `Upload failed with status ${response.status}`);
  }

  return response.json();
}

export async function deleteDocumentApi(
  documentId: string,
  getToken?: () => Promise<string | null>
): Promise<{ success: boolean; message: string }> {
  return apiFetch<{ success: boolean; message: string }>(
    `/api/v1/documents/${documentId}`,
    { method: 'DELETE' },
    getToken
  );
}

export async function sendKnowledgeChatApi(
  workspaceId: string,
  question: string,
  getToken?: () => Promise<string | null>
): Promise<ApiKnowledgeChatResponse> {
  return apiFetch<ApiKnowledgeChatResponse>(
    '/api/v1/knowledge/chat',
    {
      method: 'POST',
      body: JSON.stringify({ workspace_id: workspaceId, question }),
    },
    getToken
  );
}

export async function searchWorkspaceExtendedApi(
  query: string,
  workspaceId: string | null,
  filterType: string = 'all',
  getToken?: () => Promise<string | null>
): Promise<{ query: string; filter_type: string; total_results: number; results: ApiWorkspaceSearchResult[] }> {
  const params = new URLSearchParams({ q: query, filter_type: filterType });
  if (workspaceId) params.append('workspace_id', workspaceId);

  return apiFetch<{ query: string; filter_type: string; total_results: number; results: ApiWorkspaceSearchResult[] }>(
    `/api/v1/search?${params.toString()}`,
    {},
    getToken
  );
}

// --- SaaS Billing, Share Links, Presigned Uploads & 1-Click Invite Links ---

export interface WorkspaceBillingStatus {
  workspace_id: string;
  plan_tier: string;
  subscription_status: string;
  monthly_minutes_used: number;
  monthly_minutes_limit: number;
  members_count: number;
  max_members: number;
  billing_cycle_reset_at: string | null;
  has_stripe_customer: boolean;
  stripe_configured: boolean;
}

export async function fetchWorkspaceBillingApi(
  workspaceId: string,
  getToken?: () => Promise<string | null>
): Promise<WorkspaceBillingStatus> {
  return apiFetch<WorkspaceBillingStatus>(
    `/api/v1/billing/workspace/${workspaceId}`,
    {},
    getToken
  );
}

export async function createBillingCheckoutApi(
  workspaceId: string,
  planTier: 'startup' | 'pro',
  interval: 'monthly' | 'annual' = 'annual',
  getToken?: () => Promise<string | null>
): Promise<{ checkout_url: string; session_id: string }> {
  return apiFetch<{ checkout_url: string; session_id: string }>(
    '/api/v1/billing/checkout',
    {
      method: 'POST',
      body: JSON.stringify({ workspace_id: workspaceId, plan_tier: planTier, interval }),
    },
    getToken
  );
}

export async function createBillingPortalApi(
  workspaceId: string,
  getToken?: () => Promise<string | null>
): Promise<{ portal_url: string }> {
  return apiFetch<{ portal_url: string }>(
    '/api/v1/billing/portal',
    {
      method: 'POST',
      body: JSON.stringify({ workspace_id: workspaceId }),
    },
    getToken
  );
}

export async function getOrRotateInviteLinkApi(
  workspaceId: string,
  rotate = false,
  getToken?: () => Promise<string | null>
): Promise<{ invite_code: string; invite_url: string }> {
  return apiFetch<{ invite_code: string; invite_url: string }>(
    `/api/v1/workspaces/${workspaceId}/invite-link?rotate=${rotate}`,
    { method: 'POST' },
    getToken
  );
}

export async function joinWorkspaceByCodeApi(
  inviteCode: string,
  getToken?: () => Promise<string | null>
): Promise<ApiWorkspace> {
  return apiFetch<ApiWorkspace>(
    `/api/v1/workspaces/join/${encodeURIComponent(inviteCode)}`,
    { method: 'POST' },
    getToken
  );
}

export async function createMeetingShareLinkApi(
  meetingId: string,
  getToken?: () => Promise<string | null>
): Promise<{ share_token: string; share_url: string }> {
  return apiFetch<{ share_token: string; share_url: string }>(
    `/api/v1/meetings/${meetingId}/share`,
    { method: 'POST' },
    getToken
  );
}

export async function revokeMeetingShareLinkApi(
  meetingId: string,
  getToken?: () => Promise<string | null>
): Promise<void> {
  await apiFetch<void>(
    `/api/v1/meetings/${meetingId}/share`,
    { method: 'DELETE' },
    getToken
  );
}

export interface SharedMeetingPayload {
  id: string;
  title: string;
  duration_seconds: number | null;
  created_at: string | null;
  participants: Array<{ name: string; role?: string | null }>;
  summary: {
    overview: string | null;
    key_takeaways: string[];
    next_steps: string[];
  } | null;
  decisions: Array<{
    id: string;
    topic: string;
    outcome: string;
    transcript_timestamp?: string | null;
  }>;
  tasks: Array<{
    id: string;
    title: string;
    assignee_name?: string | null;
    due_date?: string | null;
    priority: import('../types').TaskPriority;
    status: import('../types').TaskStatus;
    transcript_timestamp?: string | null;
  }>;
}

export async function fetchSharedMeetingApi(shareToken: string): Promise<SharedMeetingPayload> {
  return apiFetch<SharedMeetingPayload>(`/api/v1/meetings/shared/${encodeURIComponent(shareToken)}`);
}



