import React, { useState, useEffect, useMemo } from 'react';
import {
  Users,
  Eye,
  Globe,
  Link as LinkIcon,
  Calendar,
  RefreshCw,
  Search,
  Smartphone,
  Monitor,
  ExternalLink,
  ArrowUpRight,
} from 'lucide-react';
import { PageVisit, Product } from '../../types';
import { getPageVisits, getLagosDateKey } from '../../firebase/services';

interface TrafficAnalyticsTabProps {
  products: Product[];
  customDomain?: string;
}

type DateRangeMode = 'today' | 'yesterday' | '7d' | '30d' | 'custom' | 'all';

function getPastDateKey(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return getLagosDateKey(d);
}

function formatReadableDate(dateKey: string): string {
  try {
    const [y, m, d] = dateKey.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
  } catch {
    return dateKey;
  }
}

export const TrafficAnalyticsTab: React.FC<TrafficAnalyticsTabProps> = ({
  products,
  customDomain = 'https://www.boricart.com.ng',
}) => {
  const [visits, setVisits] = useState<PageVisit[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [rangeMode, setRangeMode] = useState<DateRangeMode>('today');
  const [selectedDate, setSelectedDate] = useState<string>(() => getLagosDateKey());
  const [linkSearch, setLinkSearch] = useState<string>('');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [pageTypeFilter, setPageTypeFilter] = useState<'all' | 'product' | 'store'>('all');

  const todayKey = useMemo(() => getLagosDateKey(), []);
  const yesterdayKey = useMemo(() => getPastDateKey(1), []);

  const loadVisits = async () => {
    setIsLoading(true);
    try {
      const data = await getPageVisits(3000);
      setVisits(data);
    } catch (err) {
      console.error('Failed to load page visits:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadVisits();
  }, []);

  // Build product lookup map so product names stay up to date
  const productNameBySlug = useMemo(() => {
    const map = new Map<string, string>();
    products.forEach((p) => {
      if (p.slug) map.set(p.slug, p.name);
      if (p.id) map.set(p.id, p.name);
    });
    return map;
  }, [products]);

  // Filter visits by selected date range
  const rangeFilteredVisits = useMemo(() => {
    if (rangeMode === 'all') return visits;
    if (rangeMode === 'today') return visits.filter((v) => v.dateKey === todayKey);
    if (rangeMode === 'yesterday') return visits.filter((v) => v.dateKey === yesterdayKey);
    if (rangeMode === 'custom') return visits.filter((v) => v.dateKey === selectedDate);
    const cutoff = rangeMode === '7d' ? getPastDateKey(6) : getPastDateKey(29);
    return visits.filter((v) => v.dateKey >= cutoff);
  }, [visits, rangeMode, todayKey, yesterdayKey, selectedDate]);

  // Today vs Yesterday always-available daily stats
  const todayStats = useMemo(() => {
    const todayRows = visits.filter((v) => v.dateKey === todayKey);
    const yesterdayRows = visits.filter((v) => v.dateKey === yesterdayKey);
    return {
      todayVisitors: new Set(todayRows.map((v) => v.visitorId)).size,
      todayViews: todayRows.length,
      yesterdayVisitors: new Set(yesterdayRows.map((v) => v.visitorId)).size,
    };
  }, [visits, todayKey, yesterdayKey]);

  // Overall metrics for selected range
  const summaryMetrics = useMemo(() => {
    const uniqueVisitors = new Set(rangeFilteredVisits.map((v) => v.visitorId)).size;
    const totalViews = rangeFilteredVisits.length;

    const sourceVisitors = new Map<string, Set<string>>();
    const sourceViews = new Map<string, number>();
    const linkVisitors = new Map<string, Set<string>>();
    const linkLabelMap = new Map<string, string>();

    rangeFilteredVisits.forEach((v) => {
      const src = v.source || 'Direct';
      if (!sourceVisitors.has(src)) sourceVisitors.set(src, new Set());
      sourceVisitors.get(src)!.add(v.visitorId);
      sourceViews.set(src, (sourceViews.get(src) || 0) + 1);

      const pathKey = v.path || '/';
      if (!linkVisitors.has(pathKey)) linkVisitors.set(pathKey, new Set());
      linkVisitors.get(pathKey)!.add(v.visitorId);
      if (!linkLabelMap.has(pathKey)) {
        const resolvedName =
          (v.productSlug && productNameBySlug.get(v.productSlug)) || v.pageLabel || pathKey;
        linkLabelMap.set(pathKey, resolvedName);
      }
    });

    let topSource = { name: 'None yet', visitors: 0, views: 0 };
    sourceVisitors.forEach((set, name) => {
      if (set.size > topSource.visitors) {
        topSource = { name, visitors: set.size, views: sourceViews.get(name) || 0 };
      }
    });

    let topLink = { path: '/', label: 'No visits yet', visitors: 0 };
    linkVisitors.forEach((set, path) => {
      if (set.size > topLink.visitors) {
        topLink = { path, label: linkLabelMap.get(path) || path, visitors: set.size };
      }
    });

    return {
      uniqueVisitors,
      totalViews,
      topSource,
      topLink,
    };
  }, [rangeFilteredVisits, productNameBySlug]);

  // Traffic sources breakdown for selected range
  const sourceBreakdown = useMemo(() => {
    const map = new Map<string, { visitors: Set<string>; views: number }>();
    rangeFilteredVisits.forEach((v) => {
      const src = v.source || 'Direct';
      if (!map.has(src)) map.set(src, { visitors: new Set(), views: 0 });
      const entry = map.get(src)!;
      entry.visitors.add(v.visitorId);
      entry.views += 1;
    });

    const totalUnique = Math.max(1, summaryMetrics.uniqueVisitors);
    return Array.from(map.entries())
      .map(([source, data]) => ({
        source,
        uniqueVisitors: data.visitors.size,
        totalViews: data.views,
        sharePct: Math.round((data.visitors.size / totalUnique) * 100),
      }))
      .sort((a, b) => b.uniqueVisitors - a.uniqueVisitors || b.totalViews - a.totalViews);
  }, [rangeFilteredVisits, summaryMetrics.uniqueVisitors]);

  // Daily breakdown (last 14 days) so admin can see total site visitors per day at a glance
  const dailyTrend = useMemo(() => {
    const days: Array<{
      dateKey: string;
      uniqueVisitors: number;
      totalViews: number;
      topSource: string;
    }> = [];

    const byDay = new Map<string, PageVisit[]>();
    visits.forEach((v) => {
      if (!byDay.has(v.dateKey)) byDay.set(v.dateKey, []);
      byDay.get(v.dateKey)!.push(v);
    });

    for (let i = 0; i < 14; i++) {
      const key = getPastDateKey(i);
      const dayRows = byDay.get(key) || [];
      const uniq = new Set(dayRows.map((r) => r.visitorId)).size;
      const srcCounts = new Map<string, number>();
      dayRows.forEach((r) => {
        const s = r.source || 'Direct';
        srcCounts.set(s, (srcCounts.get(s) || 0) + 1);
      });
      let bestSource = '—';
      let bestCount = 0;
      srcCounts.forEach((cnt, s) => {
        if (cnt > bestCount) {
          bestCount = cnt;
          bestSource = s;
        }
      });
      days.push({
        dateKey: key,
        uniqueVisitors: uniq,
        totalViews: dayRows.length,
        topSource: bestSource,
      });
    }
    return days;
  }, [visits]);

  const maxDailyVisitors = useMemo(
    () => Math.max(1, ...dailyTrend.map((d) => d.uniqueVisitors)),
    [dailyTrend]
  );

  // Per-Link breakdown with exact per-link traffic source counts
  const linkBreakdown = useMemo(() => {
    const filtered = rangeFilteredVisits.filter((v) => {
      if (sourceFilter !== 'all' && (v.source || 'Direct') !== sourceFilter) return false;
      if (pageTypeFilter === 'product' && v.pageType !== 'product') return false;
      if (pageTypeFilter === 'store' && v.pageType === 'product') return false;
      return true;
    });

    const map = new Map<
      string,
      {
        path: string;
        label: string;
        pageType: PageVisit['pageType'];
        visitors: Set<string>;
        views: number;
        mobileViews: number;
        desktopViews: number;
        sources: Map<string, Set<string>>;
        lastVisited: string;
      }
    >();

    filtered.forEach((v) => {
      const pathKey = v.path || '/';
      const resolvedLabel =
        (v.productSlug && productNameBySlug.get(v.productSlug)) || v.pageLabel || pathKey;
      if (!map.has(pathKey)) {
        map.set(pathKey, {
          path: pathKey,
          label: resolvedLabel,
          pageType: v.pageType,
          visitors: new Set(),
          views: 0,
          mobileViews: 0,
          desktopViews: 0,
          sources: new Map(),
          lastVisited: v.createdAt,
        });
      }
      const row = map.get(pathKey)!;
      row.visitors.add(v.visitorId);
      row.views += 1;
      if (v.deviceType === 'Mobile') row.mobileViews += 1;
      else row.desktopViews += 1;

      const src = v.source || 'Direct';
      if (!row.sources.has(src)) row.sources.set(src, new Set());
      row.sources.get(src)!.add(v.visitorId);

      if (v.createdAt > row.lastVisited) {
        row.lastVisited = v.createdAt;
      }
    });

    const q = linkSearch.trim().toLowerCase();
    return Array.from(map.values())
      .map((item) => ({
        path: item.path,
        label: item.label,
        pageType: item.pageType,
        uniqueVisitors: item.visitors.size,
        totalViews: item.views,
        mobilePct: item.views > 0 ? Math.round((item.mobileViews / item.views) * 100) : 0,
        sourceList: Array.from(item.sources.entries())
          .map(([name, set]) => ({ name, count: set.size }))
          .sort((a, b) => b.count - a.count),
        lastVisited: item.lastVisited,
      }))
      .filter((row) => {
        if (!q) return true;
        return (
          row.label.toLowerCase().includes(q) ||
          row.path.toLowerCase().includes(q) ||
          row.sourceList.some((s) => s.name.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => b.uniqueVisitors - a.uniqueVisitors || b.totalViews - a.totalViews);
  }, [rangeFilteredVisits, sourceFilter, pageTypeFilter, linkSearch, productNameBySlug]);

  const allSourceNames = useMemo(() => {
    const set = new Set<string>();
    rangeFilteredVisits.forEach((v) => set.add(v.source || 'Direct'));
    return Array.from(set).sort();
  }, [rangeFilteredVisits]);

  const activeRangeTitle = useMemo(() => {
    if (rangeMode === 'today') return `Today (${formatReadableDate(todayKey)})`;
    if (rangeMode === 'yesterday') return `Yesterday (${formatReadableDate(yesterdayKey)})`;
    if (rangeMode === '7d') return 'Last 7 Days';
    if (rangeMode === '30d') return 'Last 30 Days';
    if (rangeMode === 'custom') return formatReadableDate(selectedDate);
    return 'All Recorded Traffic';
  }, [rangeMode, todayKey, yesterdayKey, selectedDate]);

  const cleanDomain = customDomain.replace(/\/$/, '');

  return (
    <div className="space-y-6">
      {/* Header & Date Filter Controls */}
      <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold text-[#1F1F1F]">
            Site Traffic, Per-Link Visits & Sources
          </h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Track total daily site visitors, visits to every product or page link, and exactly where visitors are coming from.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'today', label: 'Today' },
              { id: 'yesterday', label: 'Yesterday' },
              { id: '7d', label: 'Last 7 Days' },
              { id: '30d', label: 'Last 30 Days' },
              { id: 'all', label: 'All Time' },
            ] as const
          ).map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => setRangeMode(btn.id)}
              className={`px-3 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                rangeMode === btn.id
                  ? 'bg-[#1F1F1F] text-[#F5A623]'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              {btn.label}
            </button>
          ))}

          <div className="flex items-center gap-1.5 bg-gray-100 rounded-xl px-2.5 py-1.5 border border-gray-200">
            <Calendar className="w-3.5 h-3.5 text-gray-500" />
            <input
              type="date"
              value={selectedDate}
              max={todayKey}
              onChange={(e) => {
                if (e.target.value) {
                  setSelectedDate(e.target.value);
                  setRangeMode('custom');
                }
              }}
              aria-label="Select specific date"
              className="bg-transparent text-xs font-bold text-gray-800 focus:outline-none cursor-pointer"
            />
          </div>

          <button
            type="button"
            onClick={loadVisits}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-bold text-gray-800 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Top 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-gray-200 p-5 flex items-start justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
              Site Visitors ({rangeMode === 'today' ? 'Today' : activeRangeTitle})
            </span>
            <div className="text-3xl font-black text-[#1F1F1F] mt-1 tabular-nums">
              {summaryMetrics.uniqueVisitors.toLocaleString()}
            </div>
            <span className="text-xs text-gray-500 font-medium tabular-nums mt-1 block">
              {summaryMetrics.totalViews.toLocaleString()} total page views
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-[#D98200] flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-gray-200 p-5 flex items-start justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
              Total Visitors Today (WAT)
            </span>
            <div className="text-3xl font-black text-[#1F1F1F] mt-1 tabular-nums">
              {todayStats.todayVisitors.toLocaleString()}
            </div>
            <span className="text-xs text-gray-500 font-medium tabular-nums mt-1 block">
              Yesterday: {todayStats.yesterdayVisitors.toLocaleString()} visitors • {todayStats.todayViews.toLocaleString()} views today
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
            <Eye className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-gray-200 p-5 flex items-start justify-between">
          <div className="min-w-0 pr-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
              Top Traffic Source
            </span>
            <div className="text-xl font-black text-[#1F1F1F] mt-1.5 truncate">
              {summaryMetrics.topSource.name}
            </div>
            <span className="text-xs text-gray-500 font-medium tabular-nums mt-1 block">
              {summaryMetrics.topSource.visitors.toLocaleString()} visitors ({summaryMetrics.topSource.views.toLocaleString()} visits)
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <Globe className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-gray-200 p-5 flex items-start justify-between">
          <div className="min-w-0 pr-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
              Most Visited Link
            </span>
            <div className="text-base font-black text-[#1F1F1F] mt-1.5 truncate" title={summaryMetrics.topLink.label}>
              {summaryMetrics.topLink.label}
            </div>
            <span className="text-xs text-gray-500 font-medium tabular-nums mt-1 block">
              {summaryMetrics.topLink.visitors.toLocaleString()} unique visitors
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-gray-100 text-gray-700 flex items-center justify-center shrink-0">
            <LinkIcon className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Middle Grid: Traffic Sources + Daily Site Visitors Trend */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Traffic Sources Breakdown */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-gray-100">
            <div>
              <h3 className="font-extrabold text-sm text-[#1F1F1F]">Where Visitors Come From</h3>
              <p className="text-[11px] text-gray-500">Traffic source breakdown for {activeRangeTitle}</p>
            </div>
            {sourceFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setSourceFilter('all')}
                className="text-[11px] font-bold text-[#D98200] hover:underline cursor-pointer"
              >
                Clear Filter
              </button>
            )}
          </div>

          {sourceBreakdown.length === 0 ? (
            <div className="py-10 text-center text-xs text-gray-400">
              No visits recorded for this period yet. Visits from Facebook, Instagram, TikTok, Google, WhatsApp, or direct links will appear here automatically.
            </div>
          ) : (
            <div className="space-y-3">
              {sourceBreakdown.map((item) => {
                const isSelected = sourceFilter === item.source;
                return (
                  <button
                    key={item.source}
                    type="button"
                    onClick={() => setSourceFilter(isSelected ? 'all' : item.source)}
                    className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-amber-50/70 border-[#F5A623]'
                        : 'bg-gray-50/50 border-gray-100 hover:border-gray-300'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="font-extrabold text-gray-900">{item.source}</span>
                      <div className="flex items-center gap-3 tabular-nums">
                        <span className="font-black text-[#1F1F1F]">
                          {item.uniqueVisitors.toLocaleString()} {item.uniqueVisitors === 1 ? 'visitor' : 'visitors'}
                        </span>
                        <span className="text-[11px] text-gray-500">
                          {item.totalViews.toLocaleString()} views ({item.sharePct}%)
                        </span>
                      </div>
                    </div>
                    <div className="w-full h-2 bg-gray-200 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#F5A623] rounded-full transition-all"
                        style={{ width: `${Math.max(4, item.sharePct)}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Daily Site Visitors Breakdown (Last 14 Days) */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-gray-100">
            <div>
              <h3 className="font-extrabold text-sm text-[#1F1F1F]">Daily Site Visitors (Last 14 Days)</h3>
              <p className="text-[11px] text-gray-500">Click any date row to inspect that day's links and sources</p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-gray-200 text-[11px] font-bold uppercase tracking-wider text-gray-500">
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 px-3">Daily Visitors</th>
                  <th className="py-2 px-3">Page Views</th>
                  <th className="py-2 px-3 w-36 hidden sm:table-cell">Volume</th>
                  <th className="py-2 pl-3 text-right">Top Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {dailyTrend.map((day) => {
                  const isActiveDay =
                    (rangeMode === 'today' && day.dateKey === todayKey) ||
                    (rangeMode === 'yesterday' && day.dateKey === yesterdayKey) ||
                    (rangeMode === 'custom' && day.dateKey === selectedDate);
                  const barWidth = Math.round((day.uniqueVisitors / maxDailyVisitors) * 100);
                  return (
                    <tr
                      key={day.dateKey}
                      onClick={() => {
                        setSelectedDate(day.dateKey);
                        setRangeMode(
                          day.dateKey === todayKey
                            ? 'today'
                            : day.dateKey === yesterdayKey
                            ? 'yesterday'
                            : 'custom'
                        );
                      }}
                      className={`cursor-pointer transition-colors ${
                        isActiveDay ? 'bg-amber-50/70' : 'hover:bg-gray-50'
                      }`}
                    >
                      <td className="py-2.5 pr-3 font-bold text-gray-900 whitespace-nowrap">
                        {formatReadableDate(day.dateKey)}
                        {day.dateKey === todayKey && (
                          <span className="ml-1.5 text-[10px] font-extrabold text-[#D98200]">Today</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-black text-[#1F1F1F] tabular-nums">
                        {day.uniqueVisitors.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 text-gray-600 tabular-nums">
                        {day.totalViews.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 hidden sm:table-cell">
                        <div className="w-full h-2 bg-gray-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#1F1F1F] rounded-full"
                            style={{ width: `${day.uniqueVisitors > 0 ? Math.max(6, barWidth) : 0}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-2.5 pl-3 text-right font-semibold text-gray-700">
                        {day.topSource}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Per-Link Visitors & Source Attribution Table */}
      <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-gray-100">
          <div>
            <h3 className="font-extrabold text-base text-[#1F1F1F]">
              Visitors Per Link & Traffic Sources
            </h3>
            <p className="text-xs text-gray-500">
              Exact visitor count for every product sales page and store link, with where each link's visitors came from.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search link or product..."
                value={linkSearch}
                onChange={(e) => setLinkSearch(e.target.value)}
                className="text-xs bg-gray-50 border border-gray-200 rounded-xl pl-8 pr-3 py-2 w-48 sm:w-56 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>

            <select
              value={pageTypeFilter}
              onChange={(e) => setPageTypeFilter(e.target.value as any)}
              className="text-xs font-bold bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:border-[#F5A623]"
            >
              <option value="all">All Links</option>
              <option value="product">Product Links Only</option>
              <option value="store">Store Pages Only</option>
            </select>

            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="text-xs font-bold bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:border-[#F5A623]"
            >
              <option value="all">All Sources</option>
              {allSourceNames.map((src) => (
                <option key={src} value={src}>
                  {src}
                </option>
              ))}
            </select>
          </div>
        </div>

        {isLoading ? (
          <div className="py-12 text-center text-xs text-gray-500">Loading traffic records...</div>
        ) : linkBreakdown.length === 0 ? (
          <div className="py-12 text-center text-xs text-gray-400">
            No link visits match this filter yet. Open any product link or storefront page to see live visits appear here.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-gray-200 text-[11px] font-bold uppercase tracking-wider text-gray-500">
                  <th className="py-2.5 pr-4">Page / Product Link</th>
                  <th className="py-2.5 px-3 text-right">Unique Visitors</th>
                  <th className="py-2.5 px-3 text-right">Total Views</th>
                  <th className="py-2.5 px-4">Traffic Sources (Where Visitors Came From)</th>
                  <th className="py-2.5 px-3 text-right hidden md:table-cell">Mobile %</th>
                  <th className="py-2.5 pl-3 text-right hidden sm:table-cell">Last Visit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {linkBreakdown.map((row) => (
                  <tr key={row.path} className="hover:bg-gray-50/70 transition-colors">
                    <td className="py-3.5 pr-4">
                      <div className="font-extrabold text-gray-900">{row.label}</div>
                      <a
                        href={`${cleanDomain}${row.path}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] text-gray-500 hover:text-[#D98200] font-mono inline-flex items-center gap-1 mt-0.5"
                      >
                        <span>{row.path}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </td>
                    <td className="py-3.5 px-3 text-right font-black text-sm text-[#1F1F1F] tabular-nums">
                      {row.uniqueVisitors.toLocaleString()}
                    </td>
                    <td className="py-3.5 px-3 text-right font-semibold text-gray-600 tabular-nums">
                      {row.totalViews.toLocaleString()}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
                        {row.sourceList.map((src) => (
                          <span key={src.name} className="text-gray-800 font-semibold tabular-nums">
                            <span className="font-extrabold text-[#1F1F1F]">{src.name}:</span> {src.count}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-3.5 px-3 text-right text-gray-600 tabular-nums hidden md:table-cell">
                      {row.mobilePct}%
                    </td>
                    <td className="py-3.5 pl-3 text-right text-gray-500 whitespace-nowrap tabular-nums hidden sm:table-cell">
                      {new Date(row.lastVisited).toLocaleTimeString('en-GB', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Recent Visits Activity Log */}
      <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-gray-100">
          <div>
            <h3 className="font-extrabold text-sm text-[#1F1F1F]">Recent Visitor Log</h3>
            <p className="text-[11px] text-gray-500">Latest storefront visits with source, link, and device details</p>
          </div>
          <span className="text-[11px] font-bold text-gray-500 tabular-nums">
            Showing latest {Math.min(40, rangeFilteredVisits.length)} of {rangeFilteredVisits.length}
          </span>
        </div>

        {rangeFilteredVisits.length === 0 ? (
          <div className="py-8 text-center text-xs text-gray-400">
            No visitor logs for {activeRangeTitle}.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-gray-200 text-[11px] font-bold uppercase tracking-wider text-gray-500">
                  <th className="py-2 pr-3">Time</th>
                  <th className="py-2 px-3">Visited Link</th>
                  <th className="py-2 px-3">Source</th>
                  <th className="py-2 px-3 hidden md:table-cell">Campaign / Referrer</th>
                  <th className="py-2 pl-3 text-right">Device</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rangeFilteredVisits.slice(0, 40).map((v) => {
                  const resolvedLabel =
                    (v.productSlug && productNameBySlug.get(v.productSlug)) || v.pageLabel || v.path;
                  return (
                    <tr key={v.id} className="hover:bg-gray-50/70">
                      <td className="py-2.5 pr-3 text-gray-500 whitespace-nowrap tabular-nums">
                        {new Date(v.createdAt).toLocaleString('en-GB', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="font-bold text-gray-900 block">{resolvedLabel}</span>
                        <span className="text-[11px] font-mono text-gray-500">{v.path}</span>
                      </td>
                      <td className="py-2.5 px-3 font-extrabold text-[#1F1F1F]">
                        {v.source || 'Direct'}
                      </td>
                      <td className="py-2.5 px-3 text-gray-500 max-w-xs truncate hidden md:table-cell">
                        {v.campaign
                          ? `Campaign: ${v.campaign}`
                          : v.referrer
                          ? v.referrer
                          : v.medium || 'Direct'}
                      </td>
                      <td className="py-2.5 pl-3 text-right text-gray-600 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 font-medium">
                          {v.deviceType === 'Mobile' ? (
                            <Smartphone className="w-3.5 h-3.5 text-gray-400" />
                          ) : (
                            <Monitor className="w-3.5 h-3.5 text-gray-400" />
                          )}
                          <span>{v.deviceType}</span>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
