import { useEffect, useMemo, useState } from 'react';
import SuperAdminLayout from '../../components/SuperAdminLayout';
import {
  fetchWebsiteDraftPreview,
  usePublishWebsiteMutation,
  usePublishedWebsiteQuery,
  useRestoreWebsiteVersionMutation,
  useSaveWebsiteDraftMutation,
  useWebsiteAssetsQuery,
  useWebsiteDraftQuery,
  useWebsiteVersionQuery,
  useWebsiteVersionsQuery,
  useDeleteWebsiteImageMutation,
  useUploadWebsiteImageMutation,
} from '../../queries/websiteCmsQueries';
import { websiteImages } from '../../components/public/websiteImages';

const REPEATABLES = {
  'hero.slides': { label: 'Hero slides', min: 1, max: 10, create: (index) => ({
    id: newStableId('slide'),
    name: `New slide ${index + 1}`,
    image: { assetId: null, altText: 'Describe this image', sortOrder: index, isEnabled: true },
  }) },
  'about.paragraphs': { label: 'About paragraphs', min: 1, max: 10, create: () => 'Add school information here.' },
  'hero.principles': { label: 'School principles', min: 1, max: 8, create: () => ({ id: newStableId('principle'), title: 'New principle', detail: 'Add details.' }) },
  'about.values': { label: 'School values', min: 1, max: 8, create: () => ({ id: newStableId('value'), title: 'New value', description: 'Add a description.' }) },
  'academics.lowerSecondary.pillars': { label: 'Academic pillars', min: 1, max: 10, create: () => ({ id: newStableId('pillar'), title: 'New pillar', detail: 'Add details.' }) },
  'academics.upperSecondary.streams': { label: 'Academic streams', min: 1, max: 8, create: () => ({ id: newStableId('stream'), title: 'New stream', description: 'Add a description.' }) },
  'studentLife.features': { label: 'Student life features', min: 1, max: 12, create: () => ({ id: newStableId('feature'), title: 'New feature', description: 'Add a description.' }) },
  'community.pillars': { label: 'Community groups', min: 1, max: 12, create: () => ({ id: newStableId('community'), label: 'New group', title: 'New pillar', description: 'Add a description.', value: 'Add a value.' }) },
  'footer.links': { label: 'Footer navigation links', min: 1, max: 12, create: () => ({ id: newStableId('footer-link'), label: 'New link' }) },
  'footer.socialLinks': {
    label: 'Social media links',
    min: 0,
    max: 7,
    create: (index, items) => ({
      id: ['facebook', 'instagram', 'youtube', 'tiktok', 'linkedin', 'x', 'other']
        .find((id) => !items.some((item) => item.id === id)),
      label: 'Social media',
      href: 'https://',
    }),
  },
};

const SECTION_LABELS = {
  header: 'Header & navigation',
  hero: 'Homepage hero',
  about: 'About the school',
  academics: 'Academic programs',
  studentLife: 'Student life',
  community: 'Community',
  directory: 'School directory',
  footer: 'Footer',
};
const CONTENT_SECTION_KEYS = Object.keys(SECTION_LABELS);

const IMAGE_PLACEMENTS = [
  { value: 'header.logo', label: 'School logo' },
  { value: 'about.image', label: 'About section image' },
  { value: 'studentLife.feature.image', label: 'Student life feature image' },
  { value: 'footer.logo', label: 'Footer logo' },
];

const FRIENDLY_FIELD_LABELS = {
  logo: 'School logo',
  schoolName: 'School name',
  brandName: 'School name',
  location: 'Location',
  tagline: 'Tagline',
  navigation: 'Navigation labels',
  eyebrow: 'Introductory line',
  accreditationLabel: 'Accreditation label',
  heading: 'Heading',
  description: 'Description',
  primaryButtonLabel: 'Main button label',
  secondaryButtonLabel: 'Second button label',
  slides: 'Hero slides',
  principles: 'School principles',
  kicker: 'Section introduction',
  paragraphs: 'About paragraphs',
  image: 'Image',
  imageCaption: 'Image caption',
  mottoLabel: 'Motto label',
  motto: 'School motto',
  mottoDescription: 'Motto description',
  values: 'School values',
  introduction: 'Introduction',
  lowerSecondary: 'Lower secondary',
  upperSecondary: 'Upper secondary',
  gradeLabel: 'Grades',
  tierLabel: 'Program level',
  title: 'Title',
  pillarsHeading: 'Academic pillars heading',
  pillars: 'Pillars',
  detail: 'Details',
  footerTitle: 'Program footer title',
  footerDescription: 'Program footer description',
  footerLabel: 'Program footer label',
  streams: 'Academic streams',
  badge: 'Student life badge',
  feature: 'Featured activity',
  features: 'Student life features',
  community: 'Community',
  label: 'Label',
  value: 'Key message',
  directory: 'School directory',
  schoolLabel: 'School directory label',
  accreditation: 'Accreditation information',
  contacts: 'Contact details',
  secondary: 'Additional information',
  href: 'Website or contact link',
  portal: 'Student portal',
  status: 'Status label',
  platform: 'Platform name',
  registration: 'Registration information',
  linksHeading: 'Footer links heading',
  links: 'Footer navigation links',
  contactHeading: 'Footer contact heading',
  telephone: 'Phone number',
  email: 'Email address',
  hours: 'Opening hours',
  copyright: 'Copyright text',
  informationLinkLabel: 'School information link label',
  socialLinks: 'Social media links',
  altText: 'Image description (alt text)',
  assetId: 'Image',
  isEnabled: 'Show this image',
};

const SECTION_DESCRIPTIONS = {
  header: 'Update the school identity and the labels visitors see at the top of the website.',
  hero: 'Manage the homepage introduction, its rotating images, and the school principles.',
  about: 'Tell visitors about the school, its motto, image, and values.',
  academics: 'Describe the lower- and upper-secondary programs, subjects, and streams.',
  studentLife: 'Share the activities and experiences available to students.',
  community: 'Describe the people and groups that make up the school community.',
  directory: 'Keep official school contact details and portal information up to date.',
  footer: 'Edit the school information and links shown at the bottom of every page.',
};

function titleCase(value, path = []) {
  if (value === 'heading' && path[0] === 'hero') return 'Main heading';
  if (value === 'value' && path[0] === 'community') return 'Key message';
  if (value === 'value' && path[0] === 'directory') return 'Contact value';
  return FRIENDLY_FIELD_LABELS[value]
    || value.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/^\w/, (letter) => letter.toUpperCase());
}

function newStableId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function updateAtPath(source, path, value) {
  const next = structuredClone(source);
  let target = next;
  for (const part of path.slice(0, -1)) target = target[part];
  target[path[path.length - 1]] = value;
  return next;
}

function areEqual(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function createWebsiteContentPatch(previous, next) {
  if (areEqual(previous, next)) return undefined;
  if (Array.isArray(previous) && Array.isArray(next)) {
    const allHaveIds = [...previous, ...next].every((item) => (
      item && typeof item === 'object' && typeof item.id === 'string'
    ));
    if (!allHaveIds) return structuredClone(next);

    const previousIds = previous.map((item) => item.id);
    const nextIds = next.map((item) => item.id);
    const remainingPreviousOrder = previousIds.filter((id) => nextIds.includes(id));
    const remainingNextOrder = nextIds.filter((id) => previousIds.includes(id));
    if (!areEqual(remainingPreviousOrder, remainingNextOrder)) return structuredClone(next);

    const previousById = new Map(previous.map((item) => [item.id, item]));
    const nextById = new Map(next.map((item) => [item.id, item]));
    const update = [];
    for (const item of next) {
      const oldItem = previousById.get(item.id);
      if (!oldItem) continue;
      const fields = {};
      for (const key of Object.keys(item)) {
        if (key === 'id') continue;
        const difference = createWebsiteContentPatch(oldItem[key], item[key]);
        if (difference !== undefined) fields[key] = difference;
      }
      if (Object.keys(fields).length) update.push({ id: item.id, fields });
    }

    const remove = previousIds.filter((id) => !nextById.has(id));
    const append = next.filter((item) => !previousById.has(item.id));
    if (!update.length && !remove.length && !append.length) return undefined;
    return { $op: 'items', update, remove, append };
  }

  if (previous && next && typeof previous === 'object' && typeof next === 'object'
    && !Array.isArray(previous) && !Array.isArray(next)) {
    const patch = {};
    for (const [key, value] of Object.entries(next)) {
      const difference = createWebsiteContentPatch(previous[key], value);
      if (difference !== undefined) patch[key] = difference;
    }
    return Object.keys(patch).length ? patch : undefined;
  }
  return structuredClone(next);
}

function normalizeArrayItems(path, items) {
  if (path.join('.') !== 'hero.slides') return items;
  return items.map((item, index) => ({
    ...item,
    image: { ...item.image, sortOrder: index },
  }));
}

function defaultImagePreview(path, content) {
  if (path[0] === 'header' || path[0] === 'footer') return websiteImages.logo;
  if (path[0] === 'about') return websiteImages.classroom;
  if (path[0] === 'studentLife') return websiteImages.laboratory;
  if (path[0] === 'hero') {
    const name = content.hero.slides[Number(path[2])]?.name?.toLowerCase();
    return websiteImages[name] || null;
  }
  return null;
}

function moveArrayItem(source, path, index, offset) {
  const next = structuredClone(source);
  let array = next;
  for (const part of path) array = array[part];
  const targetIndex = index + offset;
  [array[index], array[targetIndex]] = [array[targetIndex], array[index]];
  array.forEach((item, itemIndex) => {
    if (item?.image && typeof item.image.sortOrder === 'number') {
      item.image.sortOrder = itemIndex;
    }
  });
  return next;
}

function getImagePlacements(content) {
  const placements = [...IMAGE_PLACEMENTS];
  (content?.hero?.slides || []).forEach((slide, index) => {
    placements.push({
      value: `hero.slides.${index}.image`,
      label: `Homepage hero slide ${index + 1}`,
    });
  });
  return placements;
}

function formatDate(value) {
  if (!value) return 'Not available';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not available' : date.toLocaleString();
}

function contentReferencesAsset(value, assetId) {
  if (!value || typeof value !== 'object') return false;
  if (!Array.isArray(value) && value.assetId === assetId) return true;
  return Object.values(value).some((entry) => contentReferencesAsset(entry, assetId));
}

function errorMessage(error, fallback) {
  return error?.response?.data?.message || error?.message || fallback;
}

function hasWebsiteContentSections(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value)
    && CONTENT_SECTION_KEYS.every((section) => (
      value[section] && typeof value[section] === 'object' && !Array.isArray(value[section])
    )));
}

function isShortTextField(path) {
  const patterns = [
    /^header\.navigation\.\d+\.label$/,
    /^hero\.(accreditationLabel|primaryButtonLabel|secondaryButtonLabel)$/,
    /^hero\.slides\.\d+\.name$/,
    /^hero\.principles\.\d+\.(title|detail)$/,
    /^about\.(kicker|mottoLabel)$/,
    /^about\.values\.\d+\.title$/,
    /^academics\.kicker$/,
    /^academics\.(lowerSecondary|upperSecondary)\.(gradeLabel|tierLabel)$/,
    /^academics\.lowerSecondary\.pillarsHeading$/,
    /^academics\.lowerSecondary\.pillars\.\d+\.title$/,
    /^academics\.lowerSecondary\.(footerTitle|footerDescription|footerLabel)$/,
    /^academics\.upperSecondary\.streams\.\d+\.title$/,
    /^studentLife\.(kicker|badge)$/,
    /^studentLife\.feature\.(kicker|title)$/,
    /^studentLife\.features\.\d+\.title$/,
    /^community\.kicker$/,
    /^community\.pillars\.\d+\.(label|title|value)$/,
    /^directory\.(kicker|schoolLabel)$/,
    /^directory\.contacts\.\d+\.label$/,
    /^directory\.portal\.(label|status|platform)$/,
    /^footer\.(accreditation|registration|linksHeading|contactHeading|informationLinkLabel)$/,
    /^footer\.links\.\d+\.label$/,
  ];
  return patterns.some((pattern) => pattern.test(path));
}

function Card({ children, className = '' }) {
  return <section className={`rounded-2xl border border-[#d8e5ec] bg-white p-5 shadow-xs sm:p-6 ${className}`}>{children}</section>;
}

function PageHeading({ eyebrow, title, description, action }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow && <p className="mb-1 text-[11px] font-black uppercase tracking-[0.16em] text-[#66899a]">{eyebrow}</p>}
        <h1 className="text-2xl font-black tracking-tight text-[#203e4f] sm:text-3xl">{title}</h1>
        <p className="mt-1 max-w-2xl text-sm text-[#668092]">{description}</p>
      </div>
      {action}
    </div>
  );
}

function StatusNotice({ children, tone = 'amber' }) {
  const colors = tone === 'rose'
    ? 'border-rose-200 bg-rose-50 text-rose-800'
    : tone === 'green'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
      : 'border-amber-200 bg-amber-50 text-amber-900';
  return <div role="status" className={`mb-5 rounded-xl border px-4 py-3 text-sm font-semibold ${colors}`}>{children}</div>;
}

function ActionButton({ children, onClick, disabled = false, secondary = false, type = 'button' }) {
  const style = secondary
    ? 'border border-[#cfdee6] bg-white text-[#31576b] hover:bg-[#f4f8fa]'
    : 'bg-[#203e4f] text-white hover:bg-[#31576b]';
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex min-h-10 items-center justify-center rounded-xl px-4 py-2 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-50 ${style}`}
    >
      {children}
    </button>
  );
}

function ImageSelectionDialog({
  assetId,
  altText,
  assets,
  assetsLoading,
  assetsError,
  uploading,
  uploadError,
  onClose,
  onSelect,
  onUpload,
}) {
  const [activeOption, setActiveOption] = useState('library');
  const [search, setSearch] = useState('');
  const [selectedAssetId, setSelectedAssetId] = useState(assetId || '');
  const [file, setFile] = useState(null);
  const [uploadAltText, setUploadAltText] = useState(altText || '');
  const selectedAsset = assets.find((asset) => asset.id === selectedAssetId);
  const filteredAssets = assets.filter((asset) => (
    `${asset.originalFilename || ''} ${asset.defaultAltText || ''}`
      .toLowerCase()
      .includes(search.trim().toLowerCase())
  ));

  const uploadSelectedImage = async () => {
    if (!file) return;
    const uploaded = await onUpload(file, uploadAltText.trim() || file.name);
    if (uploaded) {
      onSelect(uploaded, uploadAltText.trim() || uploaded.defaultAltText);
      onClose();
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="image-picker-title" className="fixed inset-0 z-[120] flex items-center justify-center bg-[#102532]/60 p-3 sm:p-6">
      <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl sm:p-6">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-[#6b8a9b]">Website image</p>
            <h2 id="image-picker-title" className="text-xl font-black text-[#203e4f]">Choose an image</h2>
            <p className="mt-1 text-sm text-[#668092]">Reuse an image from your library or upload a new one.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close image picker" className="rounded-full px-3 py-2 font-bold text-[#55778a] hover:bg-[#edf4f7]">Close</button>
        </div>
        <div role="tablist" aria-label="Image source" className="mb-4 flex rounded-xl bg-[#edf3f6] p-1">
          {[
            ['library', 'Media Library'],
            ['upload', 'Upload from Computer'],
          ].map(([option, label]) => (
            <button
              type="button"
              role="tab"
              aria-selected={activeOption === option}
              key={option}
              onClick={() => setActiveOption(option)}
              className={`min-h-10 flex-1 rounded-lg px-3 py-2 text-sm font-bold ${activeOption === option ? 'bg-white text-[#203e4f] shadow-sm' : 'text-[#587181]'}`}
            >{label}</button>
          ))}
        </div>

        {activeOption === 'library' ? (
          <div>
            <label className="mb-3 block">
              <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-[#718a98]">Search images</span>
              <input
                type="search"
                aria-label="Search media library"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search by filename or description"
                className="w-full rounded-lg border border-[#cfdee6] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#527f96]"
              />
            </label>
            {assetsError && <StatusNotice tone="rose">{errorMessage(assetsError, 'Could not load media.')}</StatusNotice>}
            {assetsLoading ? (
              <p className="py-8 text-center text-sm text-[#718a98]">Loading media…</p>
            ) : filteredAssets.length ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {filteredAssets.map((asset) => (
                  <button
                    type="button"
                    key={asset.id}
                    onClick={() => setSelectedAssetId(asset.id)}
                    aria-label={`Select ${asset.originalFilename || asset.defaultAltText}`}
                    aria-pressed={selectedAssetId === asset.id}
                    className={`overflow-hidden rounded-xl border text-left transition ${selectedAssetId === asset.id ? 'border-[#527f96] ring-2 ring-[#527f96]/30' : 'border-[#e0e9ee] hover:border-[#9db6c3]'}`}
                  >
                    <img src={asset.secureUrl} alt={asset.defaultAltText} className="aspect-[16/10] w-full bg-[#edf3f6] object-cover" />
                    <span className="block truncate px-3 pt-2 text-sm font-bold text-[#31576b]">{asset.originalFilename || 'Website image'}</span>
                    <span className="block px-3 pb-3 pt-1 text-xs text-[#718a98]">{formatDate(asset.createdAt)}</span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-[#cfdee6] px-4 py-8 text-center">
                <p className="font-bold text-[#31576b]">{assets.length ? 'No matching images' : 'Your media library is empty'}</p>
                <p className="mt-1 text-sm text-[#718a98]">{assets.length ? 'Try another search.' : 'Choose “Upload from Computer” to add an image.'}</p>
              </div>
            )}
            {selectedAsset && (
              <div className="mt-4 grid gap-3 rounded-xl border border-[#e1e9ee] bg-[#f8fafb] p-3 sm:grid-cols-[180px_1fr] sm:items-center">
                <img src={selectedAsset.secureUrl} alt={selectedAsset.defaultAltText} className="aspect-[4/3] w-full rounded-lg object-cover" />
                <div>
                  <p className="font-bold text-[#31576b]">{selectedAsset.originalFilename || 'Website image'}</p>
                  <p className="mt-1 text-sm text-[#718a98]">{selectedAsset.defaultAltText}</p>
                  <p className="mt-1 text-xs text-[#8ba0aa]">Uploaded {formatDate(selectedAsset.createdAt)}</p>
                </div>
              </div>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <ActionButton secondary onClick={onClose}>Cancel</ActionButton>
              <ActionButton disabled={!selectedAsset || assetsLoading} onClick={() => {
                onSelect(selectedAsset);
                onClose();
              }}>Use selected image</ActionButton>
            </div>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-[1fr_260px]">
            <div className="space-y-3">
              <p className="text-sm text-[#668092]">JPG, PNG, or WebP · maximum 4 MB · SVG is not supported.</p>
              <label className="block">
                <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-[#718a98]">Choose an image file</span>
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                  aria-label="Choose image from computer"
                  onChange={(event) => setFile(event.target.files?.[0] || null)}
                  className="w-full rounded-lg border border-[#cfdee6] bg-white px-3 py-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-[#edf4f7] file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-[#31576b]"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-[#718a98]">Image description</span>
                <input
                  value={uploadAltText}
                  maxLength={500}
                  onChange={(event) => setUploadAltText(event.target.value)}
                  placeholder="Describe the image for visitors"
                  className="w-full rounded-lg border border-[#cfdee6] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#527f96]"
                />
              </label>
              {uploadError && <StatusNotice tone="rose">{uploadError}</StatusNotice>}
              <div className="flex justify-end gap-2">
                <ActionButton secondary onClick={onClose}>Cancel</ActionButton>
                <ActionButton disabled={!file || uploading} onClick={uploadSelectedImage}>{uploading ? 'Uploading…' : 'Upload and use image'}</ActionButton>
              </div>
            </div>
            <div className="flex min-h-40 items-center justify-center rounded-xl bg-[#edf3f6] p-4 text-center">
              <span className="break-all text-sm font-semibold text-[#587181]">
                {file ? `Selected: ${file.name}` : 'Choose an image to upload.'}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function SectionEditor({
  name,
  value,
  path,
  content,
  assets,
  assetsLoading,
  assetsError,
  onChange,
  onImageUpload,
  uploading,
  uploadError,
}) {
  const fullPath = path.join('.');
  const label = titleCase(name, path);
  const [showImagePicker, setShowImagePicker] = useState(false);

  if (['id', '_editorKey', 'assetId', 'sortOrder'].includes(name)) return null;

  if (Array.isArray(value)) {
    const config = REPEATABLES[fullPath];
    const collectionLabel = config?.label || label;
    return (
      <div className="w-full min-w-0 space-y-3 rounded-xl border border-[#e1e9ee] bg-[#f8fafb] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-extrabold text-[#31576b]">{collectionLabel}</h4>
            <p className="text-xs text-[#77909d]">{value.length} {value.length === 1 ? 'item' : 'items'}</p>
          </div>
          {config && (
            <button
              type="button"
              onClick={() => onChange(path, normalizeArrayItems(path, [...value, config.create(value.length, value)]))}
              disabled={value.length >= config.max}
              className="rounded-lg border border-[#cfdee6] px-3 py-1.5 text-xs font-bold text-[#31576b] hover:bg-[#f4f8fa] disabled:opacity-40"
            >
              Add {collectionLabel.toLowerCase().replace(/s$/, '')}
            </button>
          )}
        </div>
        {value.map((item, index) => {
          const itemPath = [...path, index];
          const itemTitle = typeof item === 'string'
            ? item
            : item.title || item.name || item.label || item.gradeLabel || `${collectionLabel} ${index + 1}`;
          return (
            <div key={`${fullPath}-${item?.id || index}`} className="w-full min-w-0 rounded-xl border border-[#e0e9ee] bg-white p-3 sm:p-4">
              <div className="mb-3 flex min-w-0 items-center justify-between gap-2">
                <p className="min-w-0 break-words text-sm font-extrabold text-[#31576b]">{String(itemTitle)}</p>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    aria-label={`Move ${collectionLabel} item ${index + 1} up`}
                    onClick={() => onChange([], moveArrayItem(content, path, index, -1))}
                    disabled={index === 0}
                    className="rounded-md px-2 py-1 text-xs font-bold text-[#517286] hover:bg-[#eaf1f4] disabled:opacity-30"
                  >↑</button>
                  <button
                    type="button"
                    aria-label={`Move ${collectionLabel} item ${index + 1} down`}
                    onClick={() => onChange([], moveArrayItem(content, path, index, 1))}
                    disabled={index === value.length - 1}
                    className="rounded-md px-2 py-1 text-xs font-bold text-[#517286] hover:bg-[#eaf1f4] disabled:opacity-30"
                  >↓</button>
                  {config && (
                    <button
                      type="button"
                      aria-label={`Remove ${collectionLabel} item ${index + 1}`}
                      onClick={() => onChange(path, normalizeArrayItems(path, value.filter((_, itemIndex) => itemIndex !== index)))}
                      disabled={value.length <= config.min}
                      className="rounded-md px-2 py-1 text-xs font-bold text-rose-600 hover:bg-rose-50 disabled:opacity-30"
                    >Remove</button>
                  )}
                </div>
              </div>
              <SectionEditor
                name={`${label} item ${index + 1}`}
                value={item}
                path={itemPath}
                content={content}
                assets={assets}
                assetsLoading={assetsLoading}
                assetsError={assetsError}
                onChange={onChange}
                onImageUpload={onImageUpload}
                uploading={uploading}
                uploadError={uploadError}
              />
            </div>
          );
        })}
      </div>
    );
  }

  if (typeof value === 'boolean') {
    return (
      <label className="flex min-w-0 items-center gap-2.5 break-words rounded-lg border border-[#e1e9ee] bg-white px-3 py-2.5 text-sm font-semibold text-[#31576b]">
        <input
          type="checkbox"
          checked={value}
          onChange={(event) => onChange(path, event.target.checked)}
          className="h-4 w-4 shrink-0 accent-[#31576b]"
        />
        {label}
      </label>
    );
  }

  if (typeof value === 'number') {
    return (
      <div className="min-w-0">
        <label className="mb-1 block text-xs font-bold uppercase tracking-wide text-[#718a98]">{label}</label>
        <input
          type="number"
          value={value}
          min={0}
          onChange={(event) => onChange(path, Number(event.target.value))}
          className="w-full rounded-lg border border-[#cfdee6] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#527f96]"
        />
      </div>
    );
  }

  if (value && typeof value === 'object') {
    const isImage = ['image', 'logo'].includes(name) && path.length > 1;
    const isHeroSlide = /^hero\.slides\.\d+$/.test(fullPath);
    const selectedAsset = isImage ? assets.find((asset) => asset.id === value.assetId) : null;
    const defaultPreview = isImage ? defaultImagePreview(path, content) : null;
    const imageUrl = selectedAsset?.secureUrl
      || (value.assetId ? null : defaultPreview);
    return (
      <fieldset className="min-w-0 space-y-3 rounded-xl border border-[#e1e9ee] p-3 sm:p-4">
        <legend className="px-1 text-sm font-extrabold text-[#31576b]">{label}</legend>
        {isImage && (
          <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,160px)_minmax(0,1fr)]">
            <div className="flex aspect-[4/3] min-w-0 items-center justify-center overflow-hidden rounded-xl bg-[#edf3f6]">
              {imageUrl
                ? <img src={imageUrl} alt={value.altText || label} className="h-full w-full object-cover" />
                : <span className="px-3 text-center text-xs font-semibold text-[#7993a1]">{value.assetId ? 'Saved image is not in the active media list' : 'No image preview available'}</span>}
            </div>
            <div className="min-w-0 space-y-3">
              <p className="break-words text-sm font-bold text-[#31576b]">
                {selectedAsset?.originalFilename || (value.assetId ? 'Current uploaded image' : 'Current website image')}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <ActionButton secondary onClick={() => setShowImagePicker(true)}>Choose or replace image</ActionButton>
                {value.assetId && (
                <button
                  type="button"
                  onClick={() => onChange(path, { ...value, assetId: null })}
                  className="text-xs font-bold text-rose-600 hover:text-rose-800"
                >Use website default</button>
                )}
              </div>
              <label className="block min-w-0 break-words text-xs font-bold text-[#718a98]">
                Image description for accessibility
                <input
                  aria-label={`Image description for ${label}`}
                  value={value.altText || ''}
                  maxLength={500}
                  onChange={(event) => onChange(path, { ...value, altText: event.target.value })}
                  className="mt-1 block w-full min-w-0 max-w-full rounded-lg border border-[#cfdee6] bg-white px-3 py-2.5 text-sm font-normal text-[#31576b]"
                />
              </label>
              <label className="flex min-w-0 items-center gap-2 break-words text-xs font-semibold text-[#587181]">
                <input
                  type="checkbox"
                  checked={value.isEnabled}
                  onChange={(event) => onChange(path, { ...value, isEnabled: event.target.checked })}
                  className="h-4 w-4 shrink-0 accent-[#31576b]"
                />
                Show this image
              </label>
            </div>
          </div>
        )}
        {isImage && showImagePicker && (
          <ImageSelectionDialog
            assetId={value.assetId}
            altText={value.altText}
            assets={assets}
            assetsLoading={assetsLoading}
            assetsError={assetsError}
            uploading={uploading}
            uploadError={uploadError}
            onClose={() => setShowImagePicker(false)}
            onSelect={(asset, selectedAltText) => onChange(path, {
              ...value,
              assetId: asset.id,
              altText: selectedAltText || asset.defaultAltText,
              isEnabled: true,
            })}
            onUpload={(file, altText) => onImageUpload(path, file, altText)}
          />
        )}
        {!isImage && <div className={`grid min-w-0 gap-3 ${isHeroSlide ? 'grid-cols-1' : 'sm:grid-cols-[repeat(2,minmax(0,1fr))]'}`}>
          {Object.entries(value).filter(([childName]) => !['id', '_editorKey'].includes(childName)).map(([childName, childValue]) => (
            <div key={childName} className="w-full min-w-0">
              <SectionEditor
                name={childName}
                value={childValue}
                path={[...path, childName]}
                content={content}
                assets={assets}
                assetsLoading={assetsLoading}
                assetsError={assetsError}
                onChange={onChange}
                onImageUpload={onImageUpload}
                uploading={uploading}
                uploadError={uploadError}
              />
            </div>
          ))}
        </div>}
      </fieldset>
    );
  }

  const text = value == null ? '' : String(value);
  const isLong = text.length > 120
    || ['description', 'paragraphs', 'introduction', 'detail', 'caption', 'mottoDescription', 'accreditation', 'registration', 'hours', 'copyright', 'secondary']
      .some((field) => name.toLowerCase().includes(field.toLowerCase()) || fullPath.split('.').includes(field));
  const nullableText = ['href', 'secondary'].includes(name);
  const maxLength = name === 'altText'
    ? 500
    : name === 'href'
      ? 512
      : isShortTextField(fullPath)
        ? 200
        : 5000;
  return (
    <div className="min-w-0">
      <label className="mb-1 block text-xs font-bold uppercase tracking-wide text-[#718a98]" htmlFor={`website-${fullPath}`}>
        {label}
      </label>
      {isLong ? (
        <textarea
          id={`website-${fullPath}`}
          aria-label={`Edit ${label}`}
          value={text}
          maxLength={maxLength}
          rows={3}
          onChange={(event) => onChange(path, event.target.value || (nullableText ? null : ''))}
          className="w-full resize-y rounded-lg border border-[#cfdee6] bg-white px-3 py-2.5 text-sm leading-6 outline-none focus:border-[#527f96]"
        />
      ) : (
        <input
          id={`website-${fullPath}`}
          aria-label={`Edit ${label}`}
          value={text}
          maxLength={maxLength}
          onChange={(event) => onChange(path, event.target.value || (nullableText ? null : ''))}
          className="w-full rounded-lg border border-[#cfdee6] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#527f96]"
        />
      )}
    </div>
  );
}

function DraftPreview({ content, assets }) {
  if (!content) return <p className="text-sm text-[#718a98]">Draft content is not available yet.</p>;
  const heroImage = content.hero?.slides?.find((slide) => slide.image?.isEnabled && slide.image.assetId)?.image;
  const resolveUrl = (image) => assets.find((asset) => asset.id === image?.assetId)?.secureUrl;
  return (
    <div className="overflow-hidden rounded-2xl border border-[#d8e5ec] bg-[#f8fafb]">
      <div className="border-b border-[#e0e9ee] bg-white px-5 py-3 text-xs font-bold uppercase tracking-wide text-[#668092]">
        Draft preview · content-only representation
      </div>
      <div className="grid gap-5 p-4 sm:p-6">
        <section className="overflow-hidden rounded-2xl bg-[#203e4f] text-white">
          {resolveUrl(heroImage) && <img src={resolveUrl(heroImage)} alt={heroImage.altText} className="h-48 w-full object-cover sm:h-64" />}
          <div className="p-5 sm:p-8">
            <p className="text-xs font-bold uppercase tracking-widest text-white/70">{content.hero?.eyebrow}</p>
            <h2 className="mt-3 max-w-3xl text-2xl font-black sm:text-4xl">{content.hero?.heading}</h2>
            <p className="mt-3 max-w-2xl text-sm text-white/80">{content.hero?.description}</p>
          </div>
        </section>
        {['about', 'academics', 'studentLife', 'community', 'directory', 'footer'].map((section) => (
          content[section] && (
            <section key={section} className="rounded-xl border border-[#e1e9ee] bg-white p-4 sm:p-5">
              <p className="text-[10px] font-black uppercase tracking-widest text-[#6b8a9b]">{SECTION_LABELS[section]}</p>
              <h3 className="mt-1 text-lg font-black text-[#203e4f]">{content[section].heading || content[section].brandName}</h3>
              <p className="mt-2 text-sm leading-6 text-[#587181]">
                {content[section].introduction || content[section].paragraphs?.[0] || content[section].description || content[section].description}
              </p>
              {section === 'about' && content.about.image?.assetId && resolveUrl(content.about.image) && (
                <img src={resolveUrl(content.about.image)} alt={content.about.image.altText} className="mt-4 max-h-56 w-full rounded-lg object-cover" />
              )}
              {section === 'directory' && (
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {(content.directory.contacts || []).map((contact) => (
                    <div key={contact.id} className="rounded-lg bg-[#f5f8fa] p-3">
                      <p className="text-xs font-bold text-[#6b8a9b]">{contact.label}</p>
                      <p className="mt-1 text-sm font-semibold text-[#31576b]">{contact.value}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )
        ))}
      </div>
    </div>
  );
}

function Dashboard({ draft, published, versions, dirty, onNavigate, onRetry }) {
  const isPublished = published.data?.published;
  const latestVersion = versions.data?.[0];
  const cards = [
    { label: 'Publishing status', value: isPublished ? 'Published' : 'Not published', tone: isPublished ? 'text-emerald-700 bg-emerald-50' : 'text-amber-800 bg-amber-50' },
    { label: 'Current version', value: published.data?.version?.versionNumber ? `Version ${published.data.version.versionNumber}` : 'No version yet', tone: 'text-[#31576b] bg-[#edf4f7]' },
    { label: 'Draft status', value: dirty ? 'Unsaved changes' : hasWebsiteContentSections(draft.data?.content) ? 'Saved draft' : isPublished ? 'Needs initialization' : 'Unavailable', tone: dirty ? 'text-amber-800 bg-amber-50' : 'text-[#31576b] bg-[#edf4f7]' },
  ];
  return (
    <>
      <PageHeading eyebrow="Website content management" title="Landing page overview" description="Manage the public Biyyaf Secondary School website without changing the SMS experience." />
      {(draft.isError || published.isError || versions.isError) && (
        <StatusNotice tone="rose">
          CMS data could not be loaded. The backend may be unreachable, or the CMS tables may not yet be migrated. {errorMessage(draft.error || published.error || versions.error, 'Please try again later.')}
          <button type="button" onClick={onRetry} className="ml-2 underline">Retry</button>
        </StatusNotice>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map((card) => (
          <Card key={card.label}>
            <p className="text-xs font-black uppercase tracking-wide text-[#718a98]">{card.label}</p>
            <p className="mt-3 text-2xl font-black text-[#203e4f]">{card.value}</p>
            {card.label === 'Current version' && published.data?.version?.publishedAt && (
              <p className="mt-1 text-xs text-[#718a98]">Published {formatDate(published.data.version.publishedAt)}</p>
            )}
          </Card>
        ))}
      </div>
      <div className="mt-5 grid gap-5 xl:grid-cols-[1.3fr_0.7fr]">
        <Card className="min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-black text-[#203e4f]">Draft workspace</h2>
              <p className="mt-1 text-sm text-[#668092]">Last saved {formatDate(draft.data?.updatedAt)}</p>
            </div>
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${dirty ? 'bg-amber-50 text-amber-800' : 'bg-[#edf4f7] text-[#31576b]'}`}>
              {dirty ? 'Unsaved edits' : draft.data ? `Revision ${draft.data.draftRevision}` : 'Not loaded'}
            </span>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <ActionButton onClick={() => onNavigate('editor')}>Edit content</ActionButton>
            <ActionButton secondary onClick={() => onNavigate('media')}>Media library</ActionButton>
            <ActionButton secondary onClick={() => onNavigate('preview')}>Preview draft</ActionButton>
            <ActionButton secondary onClick={() => onNavigate('history')}>Version history</ActionButton>
          </div>
        </Card>
        <Card>
          <h2 className="text-lg font-black text-[#203e4f]">Latest published snapshot</h2>
          {latestVersion ? (
            <div className="mt-3">
              <p className="text-sm font-bold text-[#31576b]">Version {latestVersion.versionNumber}</p>
              <p className="mt-1 text-xs text-[#718a98]">Published {formatDate(latestVersion.publishedAt)}</p>
            </div>
          ) : (
            <p className="mt-3 text-sm text-[#718a98]">No published versions are available.</p>
          )}
          <button type="button" onClick={() => onNavigate('history')} className="mt-4 text-sm font-bold text-[#3b6b82] hover:underline">
            Review snapshots →
          </button>
        </Card>
      </div>
    </>
  );
}

function ContentEditor({
  content,
  assets,
  assetsLoading,
  assetsError,
  onChange,
  onImageUpload,
  uploading,
  dirty,
  stale,
  saving,
  onSave,
  onReload,
  error,
  uploadError,
  usingPublishedStartingContent,
}) {
  const [activeSection, setActiveSection] = useState(CONTENT_SECTION_KEYS[0]);
  if (!content || !hasWebsiteContentSections(content)) {
    return (
      <>
        <PageHeading eyebrow="Draft workspace" title="Edit website content" description="Update each part of the school website using the existing published content as your starting point." />
        <StatusNotice>
          Website content defaults are not available in the draft response yet. Retry loading the draft before making changes.
        </StatusNotice>
      </>
    );
  }
  return (
    <>
      <PageHeading eyebrow="Draft workspace" title="Edit website content" description="Choose a section, make your changes, then save them as a draft. Saving does not update the public website until you publish." action={
        <ActionButton onClick={onSave} disabled={!dirty || saving}>{saving ? 'Saving…' : dirty ? 'Save draft' : 'All changes saved'}</ActionButton>
      } />
      {stale && (
        <StatusNotice>
          This draft changed on the server after you loaded it. Your edits are still on this screen. Copy any needed text, then reload the latest revision or review your edits before trying again.
          <button type="button" onClick={onReload} className="ml-2 underline">Reload latest draft</button>
        </StatusNotice>
      )}
      {usingPublishedStartingContent && (
        <StatusNotice>
          The published website is being used as the starting point. Your changes remain a draft until you publish them.
        </StatusNotice>
      )}
      {error && <StatusNotice tone="rose">{error}</StatusNotice>}
      {uploadError && <StatusNotice tone="rose">{uploadError}</StatusNotice>}
      <div className="grid gap-5 lg:grid-cols-[230px_minmax(0,1fr)]">
        <nav aria-label="Website content sections" className="flex gap-2 overflow-x-auto pb-2 lg:flex-col lg:overflow-visible">
          {CONTENT_SECTION_KEYS.map((section, index) => (
            <button
              type="button"
              key={section}
              onClick={() => setActiveSection(section)}
              aria-current={activeSection === section ? 'step' : undefined}
              className={`flex shrink-0 items-center gap-3 rounded-xl border px-3 py-3 text-left text-sm font-bold transition lg:w-full ${activeSection === section ? 'border-[#527f96] bg-[#edf4f7] text-[#203e4f]' : 'border-transparent bg-white text-[#587181] hover:border-[#d8e5ec]'}`}
            >
              <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs ${activeSection === section ? 'bg-[#203e4f] text-white' : 'bg-[#edf3f6] text-[#587181]'}`}>{index + 1}</span>
              <span>{SECTION_LABELS[section]}</span>
            </button>
          ))}
        </nav>
        <Card>
          <div className="mb-5 border-b border-[#e1e9ee] pb-4">
            <h2 className="text-xl font-black text-[#203e4f]">{SECTION_LABELS[activeSection]}</h2>
            <p className="mt-1 text-sm leading-6 text-[#668092]">{SECTION_DESCRIPTIONS[activeSection]}</p>
          </div>
          <div className="grid min-w-0 gap-4 xl:grid-cols-[repeat(2,minmax(0,1fr))]">
            {Object.entries(content[activeSection] || {}).filter(([name]) => !['id', '_editorKey'].includes(name)).map(([name, value]) => (
              <div key={name} className="w-full min-w-0">
                <SectionEditor
                  name={name}
                  value={value}
                  path={[activeSection, name]}
                  content={content}
                  assets={assets}
                  assetsLoading={assetsLoading}
                  assetsError={assetsError}
                  onChange={onChange}
                  onImageUpload={onImageUpload}
                  uploading={uploading}
                  uploadError={uploadError}
                />
              </div>
            ))}
          </div>
        </Card>
      </div>
    </>
  );
}

function MediaLibrary({
  assets,
  isLoading,
  error,
  onUpload,
  uploading,
  uploadError,
  content,
  onSelectAsset,
  deleteImage,
}) {
  const [file, setFile] = useState(null);
  const [altText, setAltText] = useState('');
  const [placement, setPlacement] = useState('');
  const [search, setSearch] = useState('');
  const [assetToDelete, setAssetToDelete] = useState(null);
  const [deleteError, setDeleteError] = useState('');
  const [deleteSuccess, setDeleteSuccess] = useState('');
  const placements = useMemo(() => getImagePlacements(content), [content]);
  const filteredAssets = useMemo(() => assets.filter((asset) => (
    `${asset.originalFilename || ''} ${asset.defaultAltText || ''}`
      .toLowerCase()
      .includes(search.trim().toLowerCase())
  )), [assets, search]);
  const isAssetUsedInEditor = assetToDelete
    ? contentReferencesAsset(content, assetToDelete.id)
    : false;

  const submitUpload = async (event) => {
    event.preventDefault();
    if (!file || !altText.trim()) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      onUpload(null, 'Choose a JPG, PNG, or WebP image.');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      onUpload(null, 'Image exceeds the 4 MB upload limit.');
      return;
    }
    const uploaded = await onUpload({ file, altText: altText.trim() });
    if (uploaded) {
      setFile(null);
      setAltText('');
      const input = document.getElementById('website-image-file');
      if (input) input.value = '';
    }
  };

  return (
    <>
      <PageHeading eyebrow="CMS media" title="Media library" description="Upload and select images for the draft. Existing published and historical references remain protected by the backend." />
      {uploadError && <StatusNotice tone="rose">{uploadError}</StatusNotice>}
      <Card className="mb-5">
        <h2 className="text-lg font-black text-[#203e4f]">Upload image</h2>
        <p className="mt-1 text-xs text-[#718a98]">JPG, PNG, or WebP · maximum 4 MB · SVG is not supported.</p>
        <form onSubmit={submitUpload} className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="website-image-file" className="mb-1 block text-xs font-bold uppercase tracking-wide text-[#718a98]">Image file</label>
            <input
              id="website-image-file"
              type="file"
              accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
              onChange={(event) => setFile(event.target.files?.[0] || null)}
              className="w-full rounded-lg border border-[#cfdee6] bg-white px-3 py-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-[#edf4f7] file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-[#31576b]"
            />
          </div>
          <div>
            <label htmlFor="website-image-alt" className="mb-1 block text-xs font-bold uppercase tracking-wide text-[#718a98]">Default alt text</label>
            <input
              id="website-image-alt"
              value={altText}
              maxLength={500}
              required
              onChange={(event) => setAltText(event.target.value)}
              placeholder="Describe the image for visitors"
              className="w-full rounded-lg border border-[#cfdee6] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#527f96]"
            />
          </div>
          <div className="sm:col-span-2">
            <ActionButton type="submit" disabled={!file || !altText.trim() || uploading}>{uploading ? 'Uploading…' : 'Upload to media library'}</ActionButton>
          </div>
        </form>
      </Card>
      <Card>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-black text-[#203e4f]">Available images</h2>
            <p className="mt-1 text-sm text-[#718a98]">{assets.length} active image{assets.length === 1 ? '' : 's'}</p>
          </div>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            {assets.length > 0 && (
              <select
                aria-label="Image placement"
                value={placement}
                onChange={(event) => setPlacement(event.target.value)}
                className="max-w-56 rounded-lg border border-[#cfdee6] bg-white px-3 py-2 text-sm"
              >
                <option value="">Choose draft placement</option>
                {placements.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            )}
            <input
              type="search"
              aria-label="Search media library"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search images"
              className="rounded-lg border border-[#cfdee6] bg-white px-3 py-2 text-sm"
            />
          </div>
        </div>
        {error && <StatusNotice tone="rose">{errorMessage(error, 'Could not load media.')}</StatusNotice>}
        {deleteSuccess && <StatusNotice tone="green">{deleteSuccess}</StatusNotice>}
        {deleteError && <StatusNotice tone="rose">{deleteError}</StatusNotice>}
        {isLoading ? (
          <p className="py-8 text-center text-sm text-[#718a98]">Loading media…</p>
        ) : filteredAssets.length ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {filteredAssets.map((asset) => (
              <article key={asset.id} className="overflow-hidden rounded-xl border border-[#e0e9ee] bg-white">
                <img src={asset.secureUrl} alt={asset.defaultAltText} className="aspect-[16/10] w-full bg-[#edf3f6] object-cover" />
                <div className="space-y-2 p-3">
                  <p className="truncate text-sm font-bold text-[#31576b]" title={asset.originalFilename || asset.defaultAltText}>{asset.originalFilename || 'Website image'}</p>
                  <p className="line-clamp-2 min-h-9 text-xs text-[#718a98]">{asset.defaultAltText}</p>
                  <p className="text-[11px] text-[#8ba0aa]">{asset.width} × {asset.height} · {(asset.fileSizeBytes / 1024).toFixed(0)} KB</p>
                  <p className="text-[11px] text-[#8ba0aa]">Uploaded {formatDate(asset.createdAt)}</p>
                  <ActionButton
                    secondary
                    disabled={!placement}
                    onClick={() => {
                      onSelectAsset(placement, asset);
                    }}
                  >Use for selected placement</ActionButton>
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteError('');
                      setDeleteSuccess('');
                      setAssetToDelete(asset);
                    }}
                    className="ml-3 text-xs font-bold text-rose-600 hover:text-rose-800"
                  >Delete image</button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-[#cfdee6] px-4 py-10 text-center">
            <p className="font-bold text-[#31576b]">{assets.length ? 'No matching images' : 'No CMS images yet'}</p>
            <p className="mt-1 text-sm text-[#718a98]">{assets.length ? 'Try another search.' : 'Upload a JPG, PNG, or WebP image to use it in the draft.'}</p>
          </div>
        )}
      </Card>
      {assetToDelete && (
        <div role="dialog" aria-modal="true" aria-labelledby="delete-image-title" className="fixed inset-0 z-[120] flex items-center justify-center bg-[#102532]/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <p className="text-[10px] font-black uppercase tracking-widest text-[#6b8a9b]">Media library</p>
            <h2 id="delete-image-title" className="mt-2 text-xl font-black text-[#203e4f]">Delete this image?</h2>
            <p className="mt-2 text-sm leading-6 text-[#668092]">
              Are you sure you want to delete this image from the Media Library? This action cannot be undone.
            </p>
            <p className="mt-2 break-all text-sm font-bold text-[#31576b]">{assetToDelete.originalFilename || assetToDelete.defaultAltText}</p>
            <p className="mt-2 text-xs leading-5 text-[#718a98]">
              Images used by the current draft, published website, or a retained version cannot be deleted. Replace or remove the image from that content first.
            </p>
            {isAssetUsedInEditor && (
              <StatusNotice tone="rose">This image is currently selected in the editor. Replace or remove it there before deleting.</StatusNotice>
            )}
            {deleteError && <StatusNotice tone="rose">{deleteError}</StatusNotice>}
            <div className="mt-5 flex justify-end gap-2">
              <ActionButton secondary onClick={() => {
                setAssetToDelete(null);
                setDeleteError('');
              }}>Cancel</ActionButton>
              <ActionButton
                disabled={deleteImage.isPending || isAssetUsedInEditor}
                onClick={async () => {
                  setDeleteError('');
                  try {
                    await deleteImage.mutateAsync(assetToDelete.id);
                    setDeleteSuccess(`${assetToDelete.originalFilename || 'Image'} was deleted from the Media Library.`);
                    setAssetToDelete(null);
                  } catch (deleteFailure) {
                    setDeleteError(errorMessage(deleteFailure, 'Image could not be deleted.'));
                  }
                }}
              >{deleteImage.isPending ? 'Deleting…' : 'Delete Image'}</ActionButton>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function VersionHistory({ versions, selectedVersionId, onSelectVersion, selectedVersion, currentRevision, onRestore, restoring, dirty }) {
  return (
    <>
      <PageHeading eyebrow="Published snapshots" title="Version history" description="Published snapshots are immutable. Restoring a version copies its content into the draft only." />
      {versions.isError && <StatusNotice tone="rose">{errorMessage(versions.error, 'Could not load version history.')}</StatusNotice>}
      <div className="grid gap-5 xl:grid-cols-[0.8fr_1.2fr]">
        <Card>
          <h2 className="mb-4 text-lg font-black text-[#203e4f]">Published versions</h2>
          {versions.isLoading ? <p className="text-sm text-[#718a98]">Loading history…</p> : versions.data?.length ? (
            <div className="space-y-2">
              {versions.data.map((version) => (
                <button
                  type="button"
                  key={version.id}
                  onClick={() => onSelectVersion(version.id)}
                  className={`w-full rounded-xl border p-4 text-left transition ${selectedVersionId === version.id ? 'border-[#527f96] bg-[#f0f6f8]' : 'border-[#e1e9ee] hover:bg-[#f7fafb]'}`}
                >
                  <span className="block font-black text-[#31576b]">Version {version.versionNumber}</span>
                  <span className="mt-1 block text-xs text-[#718a98]">{formatDate(version.publishedAt)}</span>
                  <span className="mt-1 block text-xs text-[#8ba0aa]">{version.publishedById ? 'Published by Super Admin' : 'Publisher unavailable'}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="rounded-lg bg-[#f5f8fa] p-4 text-sm text-[#718a98]">No published snapshots are available.</p>
          )}
        </Card>
        <Card>
          {!selectedVersion ? (
            <div className="py-10 text-center text-sm text-[#718a98]">Select a published version to inspect or restore it as a draft.</div>
          ) : (
            <>
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-black text-[#203e4f]">Version {selectedVersion.versionNumber}</h2>
                  <p className="mt-1 text-xs text-[#718a98]">Published {formatDate(selectedVersion.publishedAt)}</p>
                </div>
                <ActionButton
                  onClick={onRestore}
                  disabled={restoring || dirty || currentRevision == null}
                >{restoring ? 'Restoring…' : 'Restore as draft'}</ActionButton>
              </div>
              {dirty && <StatusNotice>Save or discard your unsaved edits before restoring. This action only changes the draft workspace.</StatusNotice>}
              <DraftPreview content={selectedVersion.content} assets={[]} />
            </>
          )}
        </Card>
      </div>
    </>
  );
}

export default function WebsiteCms() {
  const [activeTab, setActiveTab] = useState('overview');
  const [content, setContent] = useState(null);
  const [savedContent, setSavedContent] = useState(null);
  const [conflict, setConflict] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [uploadedAssets, setUploadedAssets] = useState([]);
  const [selectedVersionId, setSelectedVersionId] = useState(null);
  const [showPreview, setShowPreview] = useState(false);
  const [previewContent, setPreviewContent] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null);
  const [usingPublishedStartingContent, setUsingPublishedStartingContent] = useState(false);

  const draft = useWebsiteDraftQuery();
  const published = usePublishedWebsiteQuery();
  const versions = useWebsiteVersionsQuery();
  const assets = useWebsiteAssetsQuery();
  const selectedVersion = useWebsiteVersionQuery(selectedVersionId);
  const saveDraft = useSaveWebsiteDraftMutation();
  const uploadImage = useUploadWebsiteImageMutation();
  const deleteImage = useDeleteWebsiteImageMutation();
  const publishWebsite = usePublishWebsiteMutation();
  const restoreVersion = useRestoreWebsiteVersionMutation();

  const dirty = Boolean(content && savedContent && JSON.stringify(content) !== JSON.stringify(savedContent));
  const activeVersion = selectedVersion.data || null;
  const availableAssets = useMemo(
    () => [...uploadedAssets, ...(assets.data || [])]
      .filter((asset, index, list) => list.findIndex((entry) => entry.id === asset.id) === index),
    [assets.data, uploadedAssets],
  );

  useEffect(() => {
    if (draft.data && !dirty) {
      const currentDraftContent = hasWebsiteContentSections(draft.data.content)
        ? draft.data.content
        : null;
      const publishedStartingContent = published.data?.published
        && hasWebsiteContentSections(published.data.content)
        ? published.data.content
        : null;
      const contentToLoad = currentDraftContent || publishedStartingContent || draft.data.content;
      setContent(structuredClone(contentToLoad));
      setSavedContent(structuredClone(contentToLoad));
      setUsingPublishedStartingContent(Boolean(!currentDraftContent && publishedStartingContent));
      setConflict(false);
    }
  }, [draft.data, published.data, dirty]);

  const handleChange = (path, value) => {
    setContent((current) => {
      if (!current) return current;
      if (path.length === 0) return value;
      return updateAtPath(current, path, value);
    });
    setConflict(false);
    setSaveError('');
  };

  const handleSave = async () => {
    setSaveError('');
    try {
      const result = await saveDraft.mutateAsync({
        expectedDraftRevision: draft.data.draftRevision,
        content: createWebsiteContentPatch(savedContent, content) || {},
      });
      setContent(structuredClone(result.content));
      setSavedContent(structuredClone(result.content));
      setUsingPublishedStartingContent(false);
      setConflict(false);
    } catch (error) {
      if (error?.response?.status === 409) {
        setConflict(true);
        setSaveError('');
        await draft.refetch();
      } else {
        setSaveError(errorMessage(error, 'Draft could not be saved.'));
      }
    }
  };

  const reloadLatestDraft = () => {
    const persistedContent = hasWebsiteContentSections(draft.data?.content)
      ? draft.data.content
      : published.data?.content;
    if (!hasWebsiteContentSections(persistedContent)) {
      setContent(structuredClone(draft.data?.content || {}));
      setSavedContent(structuredClone(draft.data?.content || {}));
      setUsingPublishedStartingContent(false);
    } else {
      setContent(structuredClone(persistedContent));
      setSavedContent(structuredClone(persistedContent));
      setUsingPublishedStartingContent(!hasWebsiteContentSections(draft.data?.content));
    }
    setConflict(false);
    setSaveError('');
  };

  const handleUpload = async (request, localError) => {
    if (localError) {
      setUploadError(localError);
      return null;
    }
    setUploadError('');
    try {
      const asset = await uploadImage.mutateAsync(request);
      setUploadedAssets((current) => [asset, ...current.filter((item) => item.id !== asset.id)]);
      return asset;
    } catch (error) {
      setUploadError(errorMessage(error, 'Image upload failed.'));
      return null;
    }
  };

  const handleReplaceImage = async (path, file, altText) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setUploadError('Choose a JPG, PNG, or WebP image.');
      return null;
    }
    if (file.size > 4 * 1024 * 1024) {
      setUploadError('Image exceeds the 4 MB upload limit.');
      return null;
    }
    return handleUpload({
      file,
      altText: altText?.trim() || file.name,
    });
  };

  const handleSelectAsset = (placement, asset) => {
    const path = placement.split('.');
    setContent((current) => {
      if (!current) return current;
      const next = structuredClone(current);
      let image = next;
      for (const part of path) image = image[part];
      image.assetId = asset.id;
      image.altText = asset.defaultAltText;
      image.isEnabled = true;
      return next;
    });
    setSavedContent((saved) => saved);
    setActiveTab('editor');
  };

  const handlePublish = async () => {
    if (!draft.data || !hasWebsiteContentSections(draft.data.content) || usingPublishedStartingContent || dirty) return;
    try {
      await publishWebsite.mutateAsync({
        expectedDraftRevision: draft.data.draftRevision,
        expectedPublishedVersionNumber: published.data?.version?.versionNumber || 0,
      });
      setConfirmAction(null);
    } catch (error) {
      if (error?.response?.status === 409) {
        setConflict(true);
        await draft.refetch();
      }
      else setSaveError(errorMessage(error, 'Publishing failed.'));
      setConfirmAction(null);
    }
  };

  const handleRestore = async () => {
    if (!activeVersion || !draft.data || dirty) return;
    try {
      const restored = await restoreVersion.mutateAsync({
        versionId: activeVersion.id,
        expectedDraftRevision: draft.data.draftRevision,
      });
      setContent(structuredClone(restored.content));
      setSavedContent(structuredClone(restored.content));
      setUsingPublishedStartingContent(false);
      setSelectedVersionId(null);
      setActiveTab('editor');
    } catch (error) {
      if (error?.response?.status === 409) {
        setConflict(true);
        await draft.refetch();
      }
      else setSaveError(errorMessage(error, 'Version could not be restored.'));
    }
  };

  const queryPreview = async () => {
    if ((dirty || usingPublishedStartingContent) && content) {
      setPreviewContent(structuredClone(content));
      setShowPreview(true);
      return;
    }
    try {
      const preview = await fetchWebsiteDraftPreview();
      setPreviewContent(preview.content);
      setShowPreview(true);
    } catch (error) {
      setSaveError(errorMessage(error, 'Draft preview could not be loaded.'));
    }
  };

  const nav = [
    ['overview', 'Overview'],
    ['editor', 'Content editor'],
    ['media', 'Media library'],
    ['history', 'Version history'],
  ];

  return (
    <SuperAdminLayout pageTitle="Manage Landing Page">
      <div className="mx-auto max-w-[1500px]">
        <div className="mb-5 flex flex-col gap-3 border-b border-[#d8e5ec] pb-3 sm:flex-row sm:items-center sm:justify-between">
          <nav aria-label="Landing page CMS" className="flex gap-1 overflow-x-auto">
            {nav.map(([key, label]) => (
              <button
                type="button"
                key={key}
                onClick={() => setActiveTab(key)}
                aria-current={activeTab === key ? 'page' : undefined}
                className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm font-bold transition ${activeTab === key ? 'bg-[#203e4f] text-white' : 'text-[#587181] hover:bg-white'}`}
              >{label}</button>
            ))}
          </nav>
          <div className="flex flex-wrap gap-2">
            <ActionButton secondary onClick={queryPreview}>Preview</ActionButton>
            <ActionButton
              onClick={() => setConfirmAction('publish')}
              disabled={!draft.data
                || !published.data
                || !hasWebsiteContentSections(draft.data.content)
                || usingPublishedStartingContent
                || dirty
                || publishWebsite.isPending}
            >{publishWebsite.isPending ? 'Publishing…' : 'Publish changes'}</ActionButton>
          </div>
        </div>

        {conflict && activeTab !== 'editor' && (
          <StatusNotice>
            The saved draft revision changed. Your unsaved edits remain in the editor. Open Content editor to compare or reload the latest draft.
            <button type="button" onClick={() => setActiveTab('editor')} className="ml-2 underline">Open editor</button>
          </StatusNotice>
        )}

        {activeTab === 'overview' && (
          <Dashboard
            draft={draft}
            published={published}
            versions={versions}
            dirty={dirty}
            onNavigate={setActiveTab}
            onRetry={() => {
              draft.refetch();
              published.refetch();
              versions.refetch();
              assets.refetch();
            }}
          />
        )}
        {activeTab === 'editor' && (
          <ContentEditor
            content={content}
            assets={availableAssets}
            assetsLoading={assets.isLoading}
            assetsError={assets.error}
            onChange={handleChange}
            onImageUpload={handleReplaceImage}
            uploading={uploadImage.isPending}
            dirty={dirty}
            stale={conflict}
            saving={saveDraft.isPending}
            onSave={handleSave}
            onReload={reloadLatestDraft}
            error={saveError}
            uploadError={uploadError}
            usingPublishedStartingContent={usingPublishedStartingContent}
          />
        )}
        {activeTab === 'media' && (
          <MediaLibrary
            assets={availableAssets}
            isLoading={assets.isLoading}
            error={assets.error}
            onUpload={handleUpload}
            uploading={uploadImage.isPending}
            uploadError={uploadError}
            content={content}
            onSelectAsset={handleSelectAsset}
            deleteImage={deleteImage}
          />
        )}
        {activeTab === 'history' && (
          <VersionHistory
            versions={versions}
            selectedVersionId={selectedVersionId}
            onSelectVersion={setSelectedVersionId}
            selectedVersion={activeVersion}
            currentRevision={draft.data?.draftRevision}
            onRestore={() => setConfirmAction('restore')}
            restoring={restoreVersion.isPending}
            dirty={dirty}
          />
        )}

        {showPreview && (
          <div role="dialog" aria-modal="true" aria-labelledby="website-preview-title" className="fixed inset-0 z-[100] flex items-center justify-center bg-[#102532]/60 p-3 sm:p-6">
            <div className="max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl sm:p-6">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-widest text-[#6b8a9b]">Protected draft preview</p>
                  <h2 id="website-preview-title" className="text-xl font-black text-[#203e4f]">Review website content</h2>
                </div>
                <button type="button" onClick={() => setShowPreview(false)} aria-label="Close preview" className="rounded-full px-3 py-2 font-bold text-[#55778a] hover:bg-[#edf4f7]">Close</button>
              </div>
              {previewContent && <DraftPreview content={previewContent} assets={assets.data || []} />}
              <div className="mt-4 flex justify-end">
                <ActionButton secondary onClick={() => setShowPreview(false)}>Return to editor</ActionButton>
              </div>
            </div>
          </div>
        )}

        {confirmAction && (
          <div role="dialog" aria-modal="true" className="fixed inset-0 z-[110] flex items-center justify-center bg-[#102532]/60 p-4">
            <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
              <p className="text-[10px] font-black uppercase tracking-widest text-[#6b8a9b]">Confirm action</p>
              <h2 className="mt-2 text-xl font-black text-[#203e4f]">{confirmAction === 'publish' ? 'Publish this draft?' : `Restore version ${activeVersion?.versionNumber}?`}</h2>
              <p className="mt-2 text-sm leading-6 text-[#668092]">
                {confirmAction === 'publish'
                  ? 'This creates a new published snapshot and makes it visible on the public website. Publishing cannot be undone, but a later draft can be published.'
                  : 'This copies the selected immutable snapshot into the draft workspace. It does not publish or alter any historical version.'}
              </p>
              <div className="mt-5 flex justify-end gap-2">
                <ActionButton secondary onClick={() => setConfirmAction(null)}>Cancel</ActionButton>
                <ActionButton
                  onClick={confirmAction === 'publish' ? handlePublish : handleRestore}
                  disabled={confirmAction === 'publish' ? publishWebsite.isPending : restoreVersion.isPending}
                >{confirmAction === 'publish' ? 'Confirm publish' : 'Restore as draft'}</ActionButton>
              </div>
            </div>
          </div>
        )}
      </div>
    </SuperAdminLayout>
  );
}
