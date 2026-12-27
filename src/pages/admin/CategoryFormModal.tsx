import React, { useState, useEffect, useMemo } from 'react';
import { X, Upload, AlertCircle } from 'lucide-react';
import { Category } from '../../types';
import { slugify, uploadProductImage } from '../../firebase/services';
import {
  CATEGORY_THEME_PRESETS,
  computeContrastRatio,
  isAccessibleContrast,
  isValidHexColor,
  resolveCategoryTheme,
  type CategoryThemePreset,
} from '../../utils/themeContrast';
import {
  isStagingCatalogApiEnabled,
  uploadStagingMediaAsset,
} from '../../services/stagingCatalogService';

interface CategoryFormModalProps {
  category?: Category | null;
  isOpen: boolean;
  onClose: () => void;
  onSave: (catData: Partial<Category> & { name: string }) => Promise<void>;
}

const CAT_PRESET_KEYS: Array<Exclude<CategoryThemePreset, 'custom'>> = [
  'gold',
  'sage',
  'teal',
  'coral',
  'blue',
];

const CATEGORY_ICON_OPTIONS = [
  { value: '', label: 'Default Grid Icon' },
  { value: 'Sparkles', label: 'Sparkles / Beauty & Hygiene' },
  { value: 'Home', label: 'Home / Living' },
  { value: 'Utensils', label: 'Kitchen & Dining' },
  { value: 'Zap', label: 'Power & Electronics' },
  { value: 'Heart', label: 'Wellness & Personal Care' },
  { value: 'Droplets', label: 'Cleaning Liquids & Sprays' },
  { value: 'Shield', label: 'Protection & Safety' },
  { value: 'Package', label: 'Bundles & Multi-Packs' },
];

export const CategoryFormModal: React.FC<CategoryFormModalProps> = ({
  category,
  isOpen,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [image, setImage] = useState('');
  const [imageAlt, setImageAlt] = useState('');
  const [iconName, setIconName] = useState('');
  const [sortOrder, setSortOrder] = useState<number>(1);
  const [status, setStatus] = useState<'draft' | 'published' | 'archived'>('draft');
  const [themePreset, setThemePreset] = useState<CategoryThemePreset>('gold');
  const [bgColor, setBgColor] = useState('#FFF3CC');
  const [fgColor, setFgColor] = useState('#111111');
  const [isUploading, setIsUploading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (category) {
      setName(category.name);
      setSlug(category.slug);
      setDescription(category.description || '');
      setImage(category.image || '');
      setImageAlt(category.imageAlt || category.name);
      setIconName(category.iconName || '');
      setSortOrder(category.sortOrder || 1);
      setStatus(category.status || (category.isVisible === false ? 'draft' : 'published'));
      setThemePreset((category.themePreset as CategoryThemePreset) || 'gold');
      setBgColor(category.bgColor || '#FFF3CC');
      setFgColor(category.fgColor || '#111111');
    } else {
      setName('');
      setSlug('');
      setDescription('');
      setImage('');
      setImageAlt('');
      setIconName('');
      setSortOrder(1);
      setStatus('draft');
      setThemePreset('gold');
      setBgColor('#FFF3CC');
      setFgColor('#111111');
    }
    setError(null);
  }, [category, isOpen]);

  const previewTheme = useMemo(
    () => resolveCategoryTheme({ themePreset, bgColor, fgColor }, 0),
    [themePreset, bgColor, fgColor]
  );
  const contrastRatio = useMemo(
    () =>
      themePreset === 'custom'
        ? computeContrastRatio(fgColor, bgColor)
        : computeContrastRatio(previewTheme.fg, previewTheme.bg),
    [themePreset, fgColor, bgColor, previewTheme]
  );

  if (!isOpen) return null;

  const handleNameChange = (val: string) => {
    setName(val);
    if (!category) {
      setSlug(slugify(val));
      if (!imageAlt) setImageAlt(val);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('Upload a PNG, JPEG, or WebP image (SVG is blocked).');
      return;
    }

    setError(null);
    setIsUploading(true);
    try {
      if (isStagingCatalogApiEnabled()) {
        const asset = await uploadStagingMediaAsset(file, 'category', imageAlt.trim() || name.trim());
        setImage(asset.resolvedUrl);
      } else {
        const uploadedUrl = await uploadProductImage(file);
        setImage(uploadedUrl);
      }
      if (!imageAlt.trim()) setImageAlt(name.trim() || 'Category image');
    } catch (err) {
      setError((err as Error)?.message || 'Could not upload image. Ensure size is ≤ 750 KB.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Category name is required.');
      return;
    }
    const cleanImg = image.trim();
    if (cleanImg.toLowerCase().startsWith('data:') || cleanImg.toLowerCase().startsWith('javascript:')) {
      setError('Inline data: or script URLs are not allowed for category images.');
      return;
    }
    if (themePreset === 'custom') {
      if (!isValidHexColor(bgColor) || !isValidHexColor(fgColor) || !isAccessibleContrast(fgColor, bgColor, 4.5)) {
        setError('Custom category colors must have at least 4.5:1 WCAG contrast.');
        return;
      }
    }

    setIsSaving(true);
    setError(null);
    try {
      await onSave({
        id: category?.id,
        name: name.trim(),
        slug: slug.trim() || slugify(name),
        description: description.trim(),
        image: cleanImg,
        imageAlt: imageAlt.trim() || name.trim(),
        iconName: iconName || undefined,
        sortOrder: Math.max(0, Number(sortOrder) || 1),
        status,
        isVisible: status === 'published',
        themePreset,
        bgColor: themePreset === 'custom' ? bgColor : null,
        fgColor: themePreset === 'custom' ? fgColor : null,
      });
      onClose();
    } catch (err) {
      setError((err as Error)?.message || 'Failed to save category.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto">
      <div className="fixed inset-0 bg-black/50 backdrop-blur-xs" onClick={onClose} />

      <div className="flex min-h-full items-center justify-center p-4">
        <div className="relative w-full max-w-lg bg-white rounded-3xl shadow-2xl border border-gray-100 overflow-hidden">
          <div className="p-6 border-b border-gray-100 flex items-center justify-between">
            <h2 className="text-lg font-black text-[#333333]">
              {category ? 'Edit Category' : 'Create New Category'}
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-gray-400 hover:text-gray-700 rounded-lg hover:bg-gray-100"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
            {error && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Category Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Smart Kitchen"
                  value={name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  className="w-full text-sm bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Slug</label>
                <input
                  type="text"
                  placeholder="smart-kitchen"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Visibility Status</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as 'draft' | 'published' | 'archived')}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5"
                >
                  <option value="draft">Draft (Hidden)</option>
                  <option value="published">Published (Visible if products exist)</option>
                  <option value="archived">Archived (Hidden)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Display Sort Order</label>
                <input
                  type="number"
                  min={0}
                  value={sortOrder}
                  onChange={(e) => setSortOrder(Number(e.target.value))}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Fallback Icon (when no photo)</label>
              <select
                value={iconName}
                onChange={(e) => setIconName(e.target.value)}
                className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5"
              >
                {CATEGORY_ICON_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Description</label>
              <textarea
                rows={2}
                placeholder="Smart, convenient kitchen appliances..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl p-3 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-gray-700">Card Accent Theme</label>
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                    contrastRatio >= 4.5 ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                  }`}
                >
                  Contrast {contrastRatio}:1
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {CAT_PRESET_KEYS.map((key) => {
                  const p = CATEGORY_THEME_PRESETS[key];
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setThemePreset(key)}
                      className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                        themePreset === key ? 'ring-2 ring-[#F5A623] border-[#111111]' : 'border-neutral-200'
                      }`}
                      style={{ backgroundColor: p.bg, color: p.fg }}
                    >
                      {p.label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setThemePreset('custom')}
                  className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold bg-white text-neutral-800 cursor-pointer ${
                    themePreset === 'custom' ? 'ring-2 ring-[#F5A623] border-[#111111]' : 'border-neutral-200'
                  }`}
                >
                  Custom
                </button>
              </div>
              {themePreset === 'custom' && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <label className="text-[11px] font-semibold text-neutral-600 space-y-1 block">
                    Background Hex
                    <input type="text" value={bgColor} onChange={(e) => setBgColor(e.target.value)} className="w-full text-xs font-mono border border-gray-200 rounded-lg px-2 py-1.5" />
                  </label>
                  <label className="text-[11px] font-semibold text-neutral-600 space-y-1 block">
                    Text Hex
                    <input type="text" value={fgColor} onChange={(e) => setFgColor(e.target.value)} className="w-full text-xs font-mono border border-gray-200 rounded-lg px-2 py-1.5" />
                  </label>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-bold text-gray-700">
                Category Card Image &amp; Alt Text
              </label>
              <div className="flex gap-2">
                <label className="cursor-pointer inline-flex items-center gap-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 px-3 py-2 rounded-xl text-xs font-bold transition-all shrink-0">
                  <Upload className="w-3.5 h-3.5 text-[#F5A623]" />
                  <span>{isUploading ? 'Uploading…' : 'Upload'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>
                <input
                  type="text"
                  placeholder="https://… or /assets/…"
                  value={image}
                  onChange={(e) => setImage(e.target.value)}
                  className="flex-1 text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2"
                />
              </div>
              <input
                type="text"
                placeholder="Accessible image alt text"
                value={imageAlt}
                onChange={(e) => setImageAlt(e.target.value)}
                className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2"
              />

              <div
                className="w-32 rounded-2xl border p-2 flex flex-col gap-1.5"
                style={{ backgroundColor: previewTheme.bg, borderColor: previewTheme.border }}
              >
                <div className="w-full aspect-[4/3] rounded-xl bg-white/80 overflow-hidden flex items-center justify-center">
                  {image ? (
                    <img src={image} alt={imageAlt || name || 'Category preview'} className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-[10px] text-neutral-400">No image</span>
                  )}
                </div>
                <p className="text-[11px] font-bold truncate" style={{ color: previewTheme.fg }}>
                  {name || 'Preview'}
                </p>
              </div>
            </div>

            <div className="pt-4 flex justify-end gap-2 border-t border-gray-100">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 border border-gray-300 text-xs font-bold rounded-xl text-gray-600 hover:bg-gray-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2 bg-[#F5A623] hover:bg-[#D98200] disabled:bg-gray-300 text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer"
              >
                {isSaving ? 'Saving...' : 'Save Category'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

