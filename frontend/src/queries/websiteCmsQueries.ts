import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../api/axios';
import type {
  PublicWebsiteContent,
  PublishedWebsiteImage,
} from '../components/public/publicWebsiteContent';

export type WebsiteJson = string | number | boolean | null | WebsiteJson[] | { [key: string]: WebsiteJson };
export type WebsiteContent = Record<string, WebsiteJson>;

export interface WebsiteDraft {
  id: string;
  documentId: string;
  content: WebsiteContent;
  draftRevision: number;
  updatedAt: string;
}

export interface WebsiteVersion {
  id: string;
  versionNumber: number;
  publishedAt: string;
  publishedById: string | null;
  content?: WebsiteContent;
}

export interface WebsiteAsset {
  id: string;
  secureUrl: string;
  originalFilename: string | null;
  defaultAltText: string;
  mimeType: string;
  format: string;
  width: number;
  height: number;
  fileSizeBytes: number;
  status: string;
  createdAt: string;
}

export interface PublishedWebsite {
  published: boolean;
  version: { versionNumber: number; publishedAt: string } | null;
  content: PublicWebsiteContent | null;
  images?: PublishedWebsiteImage[];
}

export const websiteCmsKeys = {
  draft: ['website-cms', 'draft'] as const,
  preview: ['website-cms', 'preview'] as const,
  versions: ['website-cms', 'versions'] as const,
  version: (id: string) => ['website-cms', 'version', id] as const,
  assets: ['website-cms', 'assets'] as const,
  published: ['website-cms', 'published'] as const,
};

export function useWebsiteDraftQuery() {
  return useQuery({
    queryKey: websiteCmsKeys.draft,
    queryFn: async () => (await api.get<WebsiteDraft>('/admin/website/draft')).data,
  });
}

export function useWebsiteVersionsQuery() {
  return useQuery({
    queryKey: websiteCmsKeys.versions,
    queryFn: async () => (await api.get<{ versions: WebsiteVersion[] }>('/admin/website/versions')).data.versions,
  });
}

export function useWebsiteVersionQuery(versionId: string | null) {
  return useQuery({
    queryKey: websiteCmsKeys.version(versionId || ''),
    queryFn: async () => (await api.get<WebsiteVersion>(`/admin/website/versions/${versionId}`)).data,
    enabled: Boolean(versionId),
  });
}

export function useWebsiteAssetsQuery() {
  return useQuery({
    queryKey: websiteCmsKeys.assets,
    queryFn: async () => (await api.get<{ assets: WebsiteAsset[] }>('/admin/website/images')).data.assets,
  });
}

export function usePublishedWebsiteQuery() {
  return useQuery({
    queryKey: websiteCmsKeys.published,
    queryFn: async () => (await api.get<PublishedWebsite>('/website/public')).data,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
}

export function useSaveWebsiteDraftMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (draft: { expectedDraftRevision: number; content: WebsiteContent }) => (
      await api.put<WebsiteDraft>('/admin/website/draft', draft)
    ).data,
    onSuccess: (draft) => {
      queryClient.setQueryData(websiteCmsKeys.draft, draft);
      queryClient.invalidateQueries({ queryKey: websiteCmsKeys.preview });
    },
  });
}

export function useUploadWebsiteImageMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ file, altText }: { file: File; altText: string }) => {
      const body = new FormData();
      body.append('file', file);
      body.append('altText', altText);
      return (await api.post<WebsiteAsset>('/admin/website/images', body)).data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: websiteCmsKeys.assets }),
  });
}

export function useDeleteWebsiteImageMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (assetId: string) => (
      await api.delete(`/admin/website/images/${assetId}/permanent`)
    ).data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: websiteCmsKeys.assets }),
  });
}

export function usePublishWebsiteMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (request: {
      expectedDraftRevision: number;
      expectedPublishedVersionNumber: number;
    }) => (await api.post('/admin/website/publish', request)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: websiteCmsKeys.published });
      queryClient.invalidateQueries({ queryKey: websiteCmsKeys.versions });
      queryClient.invalidateQueries({ queryKey: websiteCmsKeys.draft });
    },
  });
}

export function useRestoreWebsiteVersionMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (request: { versionId: string; expectedDraftRevision: number }) => (
      await api.post<WebsiteDraft>(
        `/admin/website/versions/${request.versionId}/restore`,
        { expectedDraftRevision: request.expectedDraftRevision },
      )
    ).data,
    onSuccess: (draft) => queryClient.setQueryData(websiteCmsKeys.draft, draft),
  });
}

export async function fetchWebsiteDraftPreview() {
  return (await api.get<{ draftRevision: number; content: WebsiteContent }>('/admin/website/draft/preview')).data;
}
