import React, { useState } from 'react';
import {
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Columns,
  Upload,
  Image as ImageIcon,
  X,
} from 'lucide-react';
import {
  SalesPageCustomSection,
  SalesPageCustomColumnItem,
} from '../../types';
import { uploadProductImage } from '../../firebase/services';

interface CustomSectionsBuilderProps {
  sections: SalesPageCustomSection[];
  onChange: (next: SalesPageCustomSection[]) => void;
}

const PLACEMENT_OPTIONS: Array<{
  value: SalesPageCustomSection['placement'];
  label: string;
}> = [
  { value: 'below_hero', label: 'Below Hero Photo' },
  { value: 'below_video', label: 'Below Video & 4-Photo Gallery' },
  { value: 'below_price', label: 'Below Price & Deal Box' },
  { value: 'below_story', label: 'Below Story, Benefits & Specs' },
  { value: 'above_checkout', label: 'Directly Above Order Form' },
  { value: 'below_checkout', label: 'Below Order Form' },
];

const STYLE_OPTIONS: Array<{
  value: SalesPageCustomSection['style'];
  label: string;
}> = [
  { value: 'light', label: 'Clean White Card' },
  { value: 'amber', label: 'Warm Amber Highlight' },
  { value: 'dark', label: 'Dark Conversion Block' },
  { value: 'emerald', label: 'Emerald Trust Block' },
];

function createEmptyColumn(index: number): SalesPageCustomColumnItem {
  return {
    id: `col-${Date.now()}-${index}-${Math.floor(Math.random() * 1000)}`,
    title: `Column ${index + 1} Title`,
    content: '',
    imageUrl: '',
    buttonText: '',
  };
}

export const CustomSectionsBuilder: React.FC<CustomSectionsBuilderProps> = ({
  sections,
  onChange,
}) => {
  const [uploadingColId, setUploadingColId] = useState<string | null>(null);

  const handleAddSection = (layout: '1-col' | '2-col' | '3-col') => {
    const colCount = layout === '1-col' ? 1 : layout === '2-col' ? 2 : 3;
    const newSection: SalesPageCustomSection = {
      id: `sec-${Date.now()}`,
      heading:
        layout === '1-col'
          ? 'Special Highlight'
          : layout === '2-col'
          ? 'Compare & See The Difference'
          : 'Key Highlights',
      subheading: '',
      layout,
      style: 'light',
      placement: 'below_story',
      columns: Array.from({ length: colCount }, (_, idx) =>
        createEmptyColumn(idx)
      ),
    };
    onChange([...sections, newSection]);
  };

  const handleRemoveSection = (sectionId: string) => {
    onChange(sections.filter((s) => s.id !== sectionId));
  };

  const handleMoveSection = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= sections.length) return;
    const copy = [...sections];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    onChange(copy);
  };

  const handleUpdateSection = (
    sectionId: string,
    patch: Partial<SalesPageCustomSection>
  ) => {
    onChange(
      sections.map((s) => (s.id === sectionId ? { ...s, ...patch } : s))
    );
  };

  const handleLayoutChange = (
    section: SalesPageCustomSection,
    nextLayout: '1-col' | '2-col' | '3-col'
  ) => {
    const minCols = nextLayout === '1-col' ? 1 : nextLayout === '2-col' ? 2 : 3;
    let nextCols = [...section.columns];
    while (nextCols.length < minCols) {
      nextCols.push(createEmptyColumn(nextCols.length));
    }
    handleUpdateSection(section.id, { layout: nextLayout, columns: nextCols });
  };

  const handleAddColumn = (section: SalesPageCustomSection) => {
    const nextCols = [
      ...section.columns,
      createEmptyColumn(section.columns.length),
    ];
    handleUpdateSection(section.id, { columns: nextCols });
  };

  const handleRemoveColumn = (section: SalesPageCustomSection, colId: string) => {
    if (section.columns.length <= 1) return;
    handleUpdateSection(section.id, {
      columns: section.columns.filter((c) => c.id !== colId),
    });
  };

  const handleUpdateColumn = (
    section: SalesPageCustomSection,
    colId: string,
    patch: Partial<SalesPageCustomColumnItem>
  ) => {
    handleUpdateSection(section.id, {
      columns: section.columns.map((c) =>
        c.id === colId ? { ...c, ...patch } : c
      ),
    });
  };

  const handleUploadColumnImage = async (
    section: SalesPageCustomSection,
    colId: string,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingColId(colId);
    try {
      const url = await uploadProductImage(file);
      handleUpdateColumn(section, colId, { imageUrl: url });
    } catch (err) {
      console.error('Column image upload error:', err);
    } finally {
      setUploadingColId(null);
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Action Bar */}
      <div className="p-4 sm:p-5 bg-white rounded-2xl border border-gray-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#F5A623] text-black flex items-center justify-center shrink-0">
            <Columns className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-black text-gray-900">
              Custom Columns & Section Builder
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Create your own 1-column, 2-column, or 3-column blocks with custom text, photos, and CTA buttons—and place them anywhere on the sales page.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => handleAddSection('1-col')}
            className="inline-flex items-center gap-1.5 bg-gray-900 hover:bg-black text-white text-xs font-bold px-3 py-2 rounded-xl transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#F5A623]" />
            <span>+ 1 Column</span>
          </button>
          <button
            type="button"
            onClick={() => handleAddSection('2-col')}
            className="inline-flex items-center gap-1.5 bg-[#F5A623] hover:bg-[#D98200] text-black text-xs font-black px-3 py-2 rounded-xl transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>+ 2 Columns</span>
          </button>
          <button
            type="button"
            onClick={() => handleAddSection('3-col')}
            className="inline-flex items-center gap-1.5 bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 text-xs font-bold px-3 py-2 rounded-xl transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>+ 3 Columns</span>
          </button>
        </div>
      </div>

      {/* Empty State */}
      {sections.length === 0 ? (
        <div className="p-8 bg-gray-50 rounded-2xl border-2 border-dashed border-gray-200 text-center space-y-2">
          <Columns className="w-8 h-8 text-gray-300 mx-auto" />
          <p className="text-sm font-bold text-gray-700">
            No custom columns added yet
          </p>
          <p className="text-xs text-gray-500 max-w-md mx-auto">
            Click one of the buttons above to add a Before &amp; After comparison, Usage Guide, Bonus Breakdown, Size Chart, or any custom column section you want on your sales page.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {sections.map((section, sIdx) => (
            <div
              key={section.id}
              className="rounded-2xl border-2 border-gray-200 bg-white overflow-hidden shadow-2xs"
            >
              {/* Section Controls Bar */}
              <div className="px-4 py-3 bg-gray-50 border-b border-gray-200 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg bg-gray-900 text-white text-xs font-black flex items-center justify-center tabular-nums">
                    {sIdx + 1}
                  </span>
                  <span className="text-xs font-black text-gray-900">
                    {section.heading || `Custom Section #${sIdx + 1}`}
                  </span>
                  <span className="text-[11px] font-semibold text-gray-500">
                    ({section.columns.length}{' '}
                    {section.columns.length === 1 ? 'column' : 'columns'})
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={sIdx === 0}
                    onClick={() => handleMoveSection(sIdx, -1)}
                    className="p-1.5 bg-white border border-gray-200 hover:bg-gray-100 disabled:opacity-40 rounded-lg text-gray-700 cursor-pointer"
                    title="Move section up"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={sIdx === sections.length - 1}
                    onClick={() => handleMoveSection(sIdx, 1)}
                    className="p-1.5 bg-white border border-gray-200 hover:bg-gray-100 disabled:opacity-40 rounded-lg text-gray-700 cursor-pointer"
                    title="Move section down"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveSection(section.id)}
                    className="p-1.5 bg-white border border-red-200 hover:bg-red-50 text-red-600 rounded-lg cursor-pointer"
                    title="Delete custom section"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Section Metadata */}
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold text-gray-700 mb-1">
                      Section Heading
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. What Makes This Different"
                      value={section.heading}
                      onChange={(e) =>
                        handleUpdateSection(section.id, {
                          heading: e.target.value,
                        })
                      }
                      className="w-full text-xs font-bold bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-gray-700 mb-1">
                      Placement on Page
                    </label>
                    <select
                      value={section.placement}
                      onChange={(e) =>
                        handleUpdateSection(section.id, {
                          placement: e.target
                            .value as SalesPageCustomSection['placement'],
                        })
                      }
                      className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                    >
                      {PLACEMENT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-gray-700 mb-1">
                      Columns Layout
                    </label>
                    <select
                      value={section.layout}
                      onChange={(e) =>
                        handleLayoutChange(
                          section,
                          e.target.value as '1-col' | '2-col' | '3-col'
                        )
                      }
                      className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                    >
                      <option value="1-col">1 Column (Full Width)</option>
                      <option value="2-col">2 Columns Side-by-Side</option>
                      <option value="3-col">3 Columns Side-by-Side</option>
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold text-gray-700 mb-1">
                      Section Subheading (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="Short supporting line below the heading..."
                      value={section.subheading || ''}
                      onChange={(e) =>
                        handleUpdateSection(section.id, {
                          subheading: e.target.value,
                        })
                      }
                      className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold text-gray-700 mb-1">
                      Card Theme Style
                    </label>
                    <select
                      value={section.style}
                      onChange={(e) =>
                        handleUpdateSection(section.id, {
                          style: e.target
                            .value as SalesPageCustomSection['style'],
                        })
                      }
                      className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                    >
                      {STYLE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Columns Grid Editor */}
                <div className="pt-2 border-t border-gray-100 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-gray-800">
                      Columns Inside This Section
                    </span>
                    <button
                      type="button"
                      onClick={() => handleAddColumn(section)}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#D98200] hover:text-black bg-amber-50 hover:bg-amber-100 border border-amber-200 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Another Column</span>
                    </button>
                  </div>

                  <div
                    className={`grid grid-cols-1 gap-3 ${
                      section.layout === '3-col'
                        ? 'lg:grid-cols-3'
                        : section.layout === '2-col'
                        ? 'sm:grid-cols-2'
                        : ''
                    }`}
                  >
                    {section.columns.map((col, cIdx) => {
                      const isBusy = uploadingColId === col.id;
                      return (
                        <div
                          key={col.id}
                          className="p-3.5 rounded-xl bg-gray-50/80 border border-gray-200 space-y-2.5"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-black text-gray-600 uppercase">
                              Column {cIdx + 1}
                            </span>
                            {section.columns.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleRemoveColumn(section, col.id)
                                }
                                className="text-gray-400 hover:text-red-600 p-1 rounded cursor-pointer"
                                title="Remove column"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-gray-700 mb-1">
                              Column Title
                            </label>
                            <input
                              type="text"
                              placeholder="e.g. Heavy-Duty Battery"
                              value={col.title}
                              onChange={(e) =>
                                handleUpdateColumn(section, col.id, {
                                  title: e.target.value,
                                })
                              }
                              className="w-full text-xs font-bold bg-white border border-gray-200 rounded-lg px-2.5 py-2 focus:outline-none focus:border-[#F5A623]"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-gray-700 mb-1">
                              Column Content / Details
                            </label>
                            <textarea
                              rows={3}
                              placeholder="Write paragraph text or line-by-line bullet points..."
                              value={col.content}
                              onChange={(e) =>
                                handleUpdateColumn(section, col.id, {
                                  content: e.target.value,
                                })
                              }
                              className="w-full text-xs bg-white border border-gray-200 rounded-lg p-2.5 focus:outline-none focus:border-[#F5A623]"
                            />
                          </div>

                          {/* Optional Image Upload / URL */}
                          <div className="space-y-1.5">
                            <label className="block text-[11px] font-bold text-gray-700">
                              Column Photo (Optional)
                            </label>
                            {col.imageUrl ? (
                              <div className="relative rounded-lg overflow-hidden border border-gray-200 bg-white h-28 flex items-center justify-center">
                                <img
                                  src={col.imageUrl}
                                  alt={col.title || `Column ${cIdx + 1}`}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleUpdateColumn(section, col.id, {
                                      imageUrl: '',
                                    })
                                  }
                                  className="absolute top-1.5 right-1.5 p-1 bg-white/90 hover:bg-red-500 hover:text-white text-gray-700 rounded-md shadow-xs cursor-pointer"
                                  title="Remove image"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5">
                                <label className="cursor-pointer inline-flex items-center gap-1 bg-white hover:bg-amber-50 border border-gray-200 text-gray-700 px-2.5 py-1.5 rounded-lg text-[11px] font-bold shrink-0">
                                  {isBusy ? (
                                    <span>Uploading...</span>
                                  ) : (
                                    <>
                                      <Upload className="w-3 h-3" />
                                      <span>Upload</span>
                                    </>
                                  )}
                                  <input
                                    type="file"
                                    accept="image/*"
                                    onChange={(e) =>
                                      handleUploadColumnImage(section, col.id, e)
                                    }
                                    className="hidden"
                                  />
                                </label>
                                <div className="relative flex-1 min-w-0">
                                  <ImageIcon className="w-3 h-3 text-gray-400 absolute left-2 top-2" />
                                  <input
                                    type="url"
                                    placeholder="or paste image URL..."
                                    value={col.imageUrl || ''}
                                    onChange={(e) =>
                                      handleUpdateColumn(section, col.id, {
                                        imageUrl: e.target.value,
                                      })
                                    }
                                    className="w-full text-[11px] bg-white border border-gray-200 rounded-lg pl-6 pr-2 py-1.5 focus:outline-none focus:border-[#F5A623]"
                                  />
                                </div>
                              </div>
                            )}
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-gray-700 mb-1">
                              Optional Button Text (Scrolls to Order Form)
                            </label>
                            <input
                              type="text"
                              placeholder="e.g. Order Now — Pay on Delivery"
                              value={col.buttonText || ''}
                              onChange={(e) =>
                                handleUpdateColumn(section, col.id, {
                                  buttonText: e.target.value,
                                })
                              }
                              className="w-full text-xs bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#F5A623]"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
