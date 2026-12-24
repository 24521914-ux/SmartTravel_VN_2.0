import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { useToast } from '../../app/providers/ToastProvider';
import type { Resource, TravelClient } from '../../shared/api';
import { cn } from '../../shared/lib/cn';
import { ConfirmDialog } from '../../shared/patterns';
import { DataTable, type DataTableColumnMeta } from '../../shared/patterns/DataTable';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  FormField,
  Icon,
  Input,
  ShortId,
  Textarea,
} from '../../shared/ui';
import { Checkbox } from '../../shared/ui/Checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../shared/ui/Select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../shared/ui/Tabs';
import { adminRankingApi } from './ranking-api';

type AdminTab = 'playground' | 'datasets' | 'eval' | 'registry' | 'analytics';

const NONE_SENTINEL = '__NONE__';

export interface AdminRankingDashboardProps {
  travel: TravelClient;
}

const fmt = (v: unknown, digits = 4) => {
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(digits) : '—';
};

const fmtPct = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? `${(n * 100).toFixed(1)}%` : '—';
};

const haversineKm = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 6371.0088 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const formatOpeningSummary = (raw: unknown, shiftsSuffix: string): string => {
  if (!Array.isArray(raw) || raw.length === 0) return '';
  const first = raw[0] as Record<string, unknown>;
  const open = String(first.open ?? first.open_time ?? '').slice(0, 5);
  const close = String(first.close ?? first.close_time ?? '').slice(0, 5);
  if (!open || !close) return '';
  return raw.length > 1 ? `${open}–${close} (+${raw.length - 1} ${shiftsSuffix})` : `${open}–${close}`;
};

type QualityBadgeVariant = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const qualityVariant = (status: unknown): QualityBadgeVariant => {
  const s = String(status ?? '').toUpperCase();
  if (s === 'PASSED' || s === 'ACTIVE' || s === 'SUCCEEDED' || s === 'HUMAN_LABELED' || s === 'REAL_BEHAVIORAL') {
    return 'success';
  }
  if (s === 'FAILED' || s === 'REJECTED') return 'danger';
  if (s === 'SYNTHETIC_FIXTURE' || s === 'PENDING' || s === 'QUALITY_PENDING' || s === 'DEMO') return 'warning';
  return 'neutral';
};

export function AdminRankingDashboard({ travel }: AdminRankingDashboardProps) {
  const { showToast } = useToast();
  const { text, locale } = useAppPreferences();
  const [tab, setTab] = useState<AdminTab>('playground');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Shared registry state
  const [configs, setConfigs] = useState<Resource[]>([]);
  const [deployments, setDeployments] = useState<Resource[]>([]);
  const [cohorts, setCohorts] = useState<Resource[]>([]);
  const [cfJobs, setCfJobs] = useState<Resource[]>([]);
  const [cfArtifacts, setCfArtifacts] = useState<Resource[]>([]);
  const [datasets, setDatasets] = useState<Resource[]>([]);
  const [evaluations, setEvaluations] = useState<Resource[]>([]);
  const [tuningJobs, setTuningJobs] = useState<Resource[]>([]);
  const [analytics, setAnalytics] = useState<Resource | null>(null);
  const [catalogPlaces, setCatalogPlaces] = useState<Resource[]>([]);
  const [categories, setCategories] = useState<Resource[]>([]);
  const [destinations, setDestinations] = useState<Resource[]>([]);
  const [geoUnits, setGeoUnits] = useState<Resource[]>([]);

  // Tab A: Playground state
  const [pgConfigA, setPgConfigA] = useState('');
  const [pgConfigB, setPgConfigB] = useState('');
  const [pgDestId, setPgDestId] = useState('');
  const [pgCatId, setPgCatId] = useState('');
  const [pgSoftTags, setPgSoftTags] = useState('quiet, heritage');
  const [pgMaxBudget, setPgMaxBudget] = useState('');
  const [pgOriginLat, setPgOriginLat] = useState('');
  const [pgOriginLon, setPgOriginLon] = useState('');
  const [pgMaxDist, setPgMaxDist] = useState('');
  const [pgTopN, setPgTopN] = useState('10');
  const [pgResult, setPgResult] = useState<Resource | null>(null);

  // Tab B: Datasets & Labeling state
  const [selectedDatasetId, setSelectedDatasetId] = useState('');
  const [selectedDatasetDetail, setSelectedDatasetDetail] = useState<Resource | null>(null);
  const [dsName, setDsName] = useState('');
  const [dsTier, setDsTier] = useState<'HUMAN_LABELED' | 'SYNTHETIC_FIXTURE' | 'REAL_BEHAVIORAL'>('HUMAN_LABELED');
  const [importFormat, setImportFormat] = useState<'JSONL' | 'CSV'>('CSV');
  const [importContent, setImportContent] = useState('');
  const [importErrors, setImportErrors] = useState<Resource[]>([]);
  const [exportOutput, setExportOutput] = useState('');
  const [labelQueryId, setLabelQueryId] = useState('q-manual-1');
  const [labelSplit, setLabelSplit] = useState<'TRAIN' | 'VALIDATION' | 'TEST'>('VALIDATION');
  const [labelPlaceId, setLabelPlaceId] = useState('');
  const [labelGrade, setLabelGrade] = useState('2');
  const [queueSplitFilter, setQueueSplitFilter] = useState<'ALL' | 'VALIDATION' | 'TEST' | 'TRAIN'>('ALL');
  const [queueStatusFilter, setQueueStatusFilter] = useState<'ALL' | 'UNLABELED' | 'LABELED' | 'INSUFFICIENT_INFO'>('ALL');
  const [queueQueryFilter, setQueueQueryFilter] = useState('ALL');
  const [savingJudgmentKey, setSavingJudgmentKey] = useState('');

  // Tab C: Eval & Tuning state
  const [evalDatasetId, setEvalDatasetId] = useState('');
  const [evalConfigId, setEvalConfigId] = useState('');
  const [evalBaselineMode, setEvalBaselineMode] = useState('HYBRID_V1');
  const [evalSplit, setEvalSplit] = useState('VALIDATION');
  const [tuneStrategy, setTuneStrategy] = useState<'RANDOM' | 'GRID'>('RANDOM');
  const [tuneSeed, setTuneSeed] = useState('42');
  const [tuneTrials, setTuneTrials] = useState('12');
  const [tuneAllowDemo, setTuneAllowDemo] = useState(false);
  const [selectedTrials, setSelectedTrials] = useState<Resource[]>([]);

  // Tab D: Config creation & Activation state
  const [cfgName, setCfgName] = useState('');
  const [cfgTag, setCfgTag] = useState('');
  const [wBasic, setWBasic] = useState('0.20');
  const [wContent, setWContent] = useState('0.45');
  const [wCf, setWCf] = useState('0.10');
  const [wContext, setWContext] = useState('0.25');
  const [activateReason, setActivateReason] = useState('');
  const [activateAllowDemo, setActivateAllowDemo] = useState(false);
  const [validateEvalRunId, setValidateEvalRunId] = useState('');
  const [validateReviewerNote, setValidateReviewerNote] = useState('');
  const [analyticsHours, setAnalyticsHours] = useState(168);

  // Confirm dialogs replacing window.confirm
  const [activateTarget, setActivateTarget] = useState<Resource | null>(null);
  const [rollbackTarget, setRollbackTarget] = useState<Resource | null>(null);

  const runAction = useCallback(
    async (fn: () => Promise<void>) => {
      setBusy(true);
      setError('');
      try {
        await fn();
      } catch (err) {
        setError(err instanceof Error ? err.message : text('Thao tác thất bại.', 'Action failed.'));
      } finally {
        setBusy(false);
      }
    },
    [text],
  );

  const refreshAll = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const [cfgs, deps, cohs, jobs, arts, dss, evals, tunes, an, placesRes, catsRes, destsRes, geoRes] =
        await Promise.all([
          adminRankingApi.listConfigs(travel).catch(() => ({ items: [] })),
          adminRankingApi.listDeployments(travel).catch(() => ({ items: [] })),
          adminRankingApi.listCohortSnapshots(travel).catch(() => ({ items: [] })),
          adminRankingApi.listCfJobs(travel).catch(() => ({ items: [] })),
          adminRankingApi.listCfArtifacts(travel).catch(() => ({ items: [] })),
          adminRankingApi.listDatasets(travel).catch(() => ({ items: [] })),
          adminRankingApi.listEvaluations(travel).catch(() => ({ items: [] })),
          adminRankingApi.listTuningJobs(travel).catch(() => ({ items: [] })),
          adminRankingApi.getAnalytics(travel, analyticsHours).catch(() => null),
          travel.readAll('catalog', '/places').catch(() => ({ items: [] })),
          travel.readAll('catalog', '/categories').catch(() => ({ items: [] })),
          travel.readAll('catalog', '/destinations').catch(() => ({ items: [] })),
          travel.readAll('catalog', '/geographic-units').catch(() => ({ items: [] })),
        ]);
      setConfigs(cfgs.items ?? []);
      setDeployments(deps.items ?? []);
      setCohorts(cohs.items ?? []);
      setCfJobs(jobs.items ?? []);
      setCfArtifacts(arts.items ?? []);
      setDatasets(dss.items ?? []);
      setEvaluations(evals.items ?? []);
      setTuningJobs(tunes.items ?? []);
      setAnalytics(an);
      setCatalogPlaces(placesRes.items ?? []);
      setCategories(catsRes.items ?? []);
      setDestinations(destsRes.items ?? []);
      setGeoUnits(geoRes.items ?? []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : text('Không tải được dữ liệu Recommendation Admin.', 'Failed to load Recommendation Admin data.'),
      );
    } finally {
      setBusy(false);
    }
  }, [travel, analyticsHours, text]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const loadDatasetDetail = useCallback(
    async (id: string) => {
      setSelectedDatasetId(id);
      if (!id) {
        setSelectedDatasetDetail(null);
        return;
      }
      await runAction(async () => {
        const detail = await adminRankingApi.getDataset(travel, id);
        setSelectedDatasetDetail(detail);
      });
    },
    [runAction, travel],
  );

  // ── Handlers ─────────────────────────────────────────────────────────────────

  const handleRunPlayground = async (e: FormEvent) => {
    e.preventDefault();
    const softPrefs: Record<string, number> = {};
    for (const raw of pgSoftTags.split(',')) {
      const k = raw.trim().toLowerCase();
      if (k) softPrefs[k] = 1.0;
    }
    const req: Record<string, unknown> = {
      topN: Math.max(1, Math.min(50, Number(pgTopN) || 10)),
      currency: 'VND',
      soft_preferences: softPrefs,
    };
    if (pgDestId) req.destination_id = pgDestId;
    if (pgCatId) req.category_ids = [pgCatId];
    if (pgMaxBudget.trim()) req.max_budget = Number(pgMaxBudget);
    if (pgOriginLat.trim() && pgOriginLon.trim()) {
      req.origin = { latitude: Number(pgOriginLat), longitude: Number(pgOriginLon) };
      if (pgMaxDist.trim()) req.max_distance_km = Number(pgMaxDist);
    }
    const body: Record<string, unknown> = { request: req };
    if (pgConfigA) body.config_version_id = pgConfigA;
    if (pgConfigB) body.compare_config_version_id = pgConfigB;

    await runAction(async () => {
      const res = await adminRankingApi.runPlayground(travel, body);
      setPgResult(res);
    });
  };

  const handleCreateDataset = async (e: FormEvent) => {
    e.preventDefault();
    if (!dsName.trim()) return;
    await runAction(async () => {
      const created = await adminRankingApi.createDataset(travel, {
        name: dsName.trim(),
        dataset_kind: 'JUDGMENT',
        provenance_tier: dsTier,
      });
      setDsName('');
      await refreshAll();
      await loadDatasetDetail(String(created.eval_dataset_id));
      showToast(text('Đã tạo phiên bản dataset đánh giá.', 'Created evaluation dataset version.'), 'success');
    });
  };

  const handleUpsertJudgment = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedDatasetId || !labelPlaceId) return;
    await runAction(async () => {
      const updated = await adminRankingApi.upsertJudgment(travel, selectedDatasetId, {
        query_id: labelQueryId.trim(),
        scenario_group: labelQueryId.trim(),
        place_id: labelPlaceId,
        relevance_grade: Number(labelGrade),
        split: labelSplit,
        request_payload: { topN: 10, currency: 'VND' },
      });
      setSelectedDatasetDetail(updated);
      await refreshAll();
      showToast(text('Đã lưu nhãn relevance (0–3).', 'Saved relevance grade (0–3).'), 'success');
    });
  };

  const handleImportJudgments = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedDatasetId || !importContent.trim()) return;
    await runAction(async () => {
      const res = await adminRankingApi.importJudgments(travel, selectedDatasetId, importFormat, importContent);
      setImportErrors((res.validation_errors as Resource[]) ?? []);
      setSelectedDatasetDetail((res.dataset as Resource) ?? null);
      await refreshAll();
      showToast(
        text(`Đã import ${String(res.imported ?? 0)} dòng judgment.`, `Imported ${String(res.imported ?? 0)} judgments.`),
        'success',
      );
    });
  };

  const handleQuickLabel = async (
    j: Resource,
    judgmentStatus: 'LABELED' | 'INSUFFICIENT_INFO' | 'UNLABELED',
    relevanceGrade: number | null,
  ) => {
    if (!selectedDatasetId) return;
    const key = `${String(j.query_id)}:${String(j.place_id)}`;
    setSavingJudgmentKey(key);
    setError('');
    try {
      const payload: Record<string, unknown> = {
        query_id: String(j.query_id),
        scenario_group: String(j.scenario_group),
        place_id: String(j.place_id),
        split: String(j.split),
        judgment_status: judgmentStatus,
        provenance: judgmentStatus === 'UNLABELED' ? 'HUMAN_REVIEW_PENDING' : 'HUMAN_UI',
      };
      if (judgmentStatus === 'LABELED' && relevanceGrade !== null) {
        payload.relevance_grade = relevanceGrade;
      }
      const updated = await adminRankingApi.upsertJudgment(travel, selectedDatasetId, payload);
      setSelectedDatasetDetail(updated);
      setDatasets(prev =>
        prev.map(ds =>
          String(ds.eval_dataset_id) === selectedDatasetId
            ? {
                ...ds,
                row_count: updated.row_count,
                query_count: updated.query_count,
                labeled_count: updated.labeled_count,
                unlabeled_count: updated.unlabeled_count,
                insufficient_info_count: updated.insufficient_info_count,
              }
            : ds,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : text('Không lưu được nhãn đánh giá.', 'Failed to save judgment.'));
    } finally {
      setSavingJudgmentKey('');
    }
  };

  const handleCreateConfig = async (e: FormEvent) => {
    e.preventDefault();
    await runAction(async () => {
      await adminRankingApi.createConfig(travel, {
        name: cfgName.trim() || `Hybrid Draft ${Date.now()}`,
        version_tag: cfgTag.trim() || undefined,
        weights: {
          basic: Number(wBasic),
          content: Number(wContent),
          collaborative: Number(wCf),
          context: Number(wContext),
        },
        normalize_weights: true,
      });
      setCfgName('');
      setCfgTag('');
      await refreshAll();
      showToast(text('Đã tạo cấu hình DRAFT mới.', 'Created new DRAFT config.'), 'success');
    });
  };

  const activeDeployment = deployments.find(d => !d.deactivated_at) ?? null;

  // ── Table Column Definitions ─────────────────────────────────────────────────

  const pgColumns = useMemo(
    () => [
      {
        accessorKey: 'rank',
        header: '#',
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => String(row.original.rank ?? '—'),
      },
      {
        id: 'place',
        accessorFn: (r: Resource) => String(r.name || r.place_id || ''),
        header: text('Địa điểm', 'Place'),
        cell: ({ row }: { row: { original: Resource } }) => (
          <strong className="font-semibold text-[var(--color-heading)]">
            {String(row.original.name || row.original.place_id)}
          </strong>
        ),
      },
      {
        accessorKey: 'final_score',
        header: text('Tổng điểm', 'Final'),
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => (
          <strong className="font-bold">{fmt(row.original.final_score, 4)}</strong>
        ),
      },
      {
        id: 'basic',
        header: 'Basic (B)',
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => {
          const s = ((row.original.scorers ?? {}) as Record<string, Resource>).basic;
          return s?.available ? fmt(s.score, 3) : `N/A (${String(s?.unavailable_reason ?? 'NONE')})`;
        },
      },
      {
        id: 'content',
        header: 'Content (C)',
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => {
          const s = ((row.original.scorers ?? {}) as Record<string, Resource>).content;
          return s?.available ? fmt(s.score, 3) : `N/A (${String(s?.unavailable_reason ?? 'NONE')})`;
        },
      },
      {
        id: 'collaborative',
        header: 'CF (F)',
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => {
          const s = ((row.original.scorers ?? {}) as Record<string, Resource>).collaborative;
          return s?.available ? fmt(s.score, 3) : `N/A (${String(s?.unavailable_reason ?? 'NONE')})`;
        },
      },
      {
        id: 'context',
        header: 'Context (X)',
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => {
          const s = ((row.original.scorers ?? {}) as Record<string, Resource>).context;
          return s?.available ? fmt(s.score, 3) : `N/A (${String(s?.unavailable_reason ?? 'NONE')})`;
        },
      },
      {
        id: 'weights',
        header: text('Trọng số hiệu lực (B/C/F/X)', 'Eff. Weights (B/C/F/X)'),
        enableSorting: false,
        cell: ({ row }: { row: { original: Resource } }) => {
          const ew = (row.original.effective_weights ?? {}) as Record<string, number>;
          return (
            <span className="tabular-nums whitespace-nowrap">
              {`${fmt(ew.basic, 2)} / ${fmt(ew.content, 2)} / ${fmt(ew.collaborative, 2)} / ${fmt(ew.context, 2)}`}
            </span>
          );
        },
      },
      {
        id: 'explanation',
        header: text('Giải thích', 'Explanation'),
        enableSorting: false,
        cell: ({ row }: { row: { original: Resource } }) => (
          <span className="text-[13px] text-[var(--color-text-secondary)]">
            {String(row.original.summary_vi ?? row.original.summary_en ?? '—')}
          </span>
        ),
      },
    ],
    [text],
  );

  const diffColumns = useMemo(
    () => [
      {
        accessorKey: 'name',
        header: text('Địa điểm', 'Place'),
      },
      {
        accessorKey: 'rank_a',
        header: 'Rank A',
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => `#${String(row.original.rank_a)}`,
      },
      {
        accessorKey: 'rank_b',
        header: 'Rank B',
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) =>
          row.original.rank_b ? `#${String(row.original.rank_b)}` : text('Ngoài Top-N', 'Outside Top-N'),
      },
      {
        accessorKey: 'rank_delta',
        header: 'Delta',
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => {
          const d = row.original.rank_delta;
          if (d == null) return '—';
          const n = Number(d);
          return n === 0 ? '0' : n > 0 ? `+${String(d)}` : String(d);
        },
      },
      {
        accessorKey: 'score_a',
        header: 'Score A',
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => fmt(row.original.score_a, 4),
      },
      {
        accessorKey: 'score_b',
        header: 'Score B',
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) =>
          row.original.score_b == null ? '—' : fmt(row.original.score_b, 4),
      },
    ],
    [text],
  );

  const datasetColumns = useMemo(
    () => [
      {
        accessorKey: 'name',
        header: text('Tên', 'Name'),
        cell: ({ row }: { row: { original: Resource } }) => {
          const d = row.original;
          return (
            <div className="flex flex-col gap-0.5">
              <strong className="font-semibold text-[var(--color-heading)]">{String(d.name)}</strong>
              <span className="text-[12px] text-[var(--color-text-secondary)] tabular-nums">
                {String(d.query_count)} {text('truy vấn', 'queries')}
              </span>
            </div>
          );
        },
      },
      {
        accessorKey: 'provenance_tier',
        header: text('Nguồn gốc', 'Provenance'),
        cell: ({ row }: { row: { original: Resource } }) => (
          <Badge variant={qualityVariant(row.original.provenance_tier)}>
            {String(row.original.provenance_tier)}
          </Badge>
        ),
      },
      {
        accessorKey: 'status',
        header: text('Trạng thái', 'Status'),
        cell: ({ row }: { row: { original: Resource } }) => (
          <Badge variant={qualityVariant(row.original.status)}>{String(row.original.status)}</Badge>
        ),
      },
      {
        id: 'progress',
        header: text('Tiến độ chấm', 'Progress'),
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => {
          const d = row.original;
          const labeled = Number(d.labeled_count ?? 0);
          const insuff = Number(d.insufficient_info_count ?? 0);
          const total = Number(d.row_count ?? 0);
          return (
            <div className="flex flex-col items-end gap-0.5">
              <span>
                <strong>{labeled}</strong>/{total} {text('đã chấm', 'labeled')}
              </span>
              {insuff > 0 && (
                <span className="text-[12px] text-[var(--color-text-secondary)]">
                  {text(`? Thiếu TT: ${insuff}`, `? Insuff.: ${insuff}`)}
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: text('Hành động', 'Actions'),
        enableSorting: false,
        meta: { align: 'right', stickyRight: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => {
          const d = row.original;
          const id = String(d.eval_dataset_id);
          const labeled = Number(d.labeled_count ?? 0);
          return (
            <div className="flex items-center justify-end gap-1.5">
              <Button
                type="button"
                size="sm"
                variant={selectedDatasetId === id ? 'primary' : 'outline'}
                onClick={() => {
                  setQueueQueryFilter('ALL');
                  void loadDatasetDetail(id);
                }}
              >
                {selectedDatasetId === id ? text('Đang mở', 'Open') : text('Chấm / Xem', 'Label / View')}
              </Button>
              {d.status === 'DRAFT' && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={busy || labeled === 0}
                  title={
                    labeled === 0
                      ? text('Cần chấm ít nhất 1 địa điểm trước khi Freeze', 'Label at least 1 place before freezing')
                      : text('Đóng băng phiên bản dataset', 'Freeze dataset version')
                  }
                  onClick={() =>
                    void runAction(async () => {
                      await adminRankingApi.freezeDataset(travel, id);
                      await refreshAll();
                      await loadDatasetDetail(id);
                      showToast(
                        text(
                          'Đã đóng băng (FREEZE) dataset kèm SHA-256 checksum.',
                          'Dataset frozen with SHA-256 checksum.',
                        ),
                        'success',
                      );
                    })
                  }
                >
                  Freeze
                </Button>
              )}
            </div>
          );
        },
      },
    ],
    [busy, loadDatasetDetail, refreshAll, runAction, selectedDatasetId, showToast, text, travel],
  );

  const evalColumns = useMemo(
    () => [
      { accessorKey: 'dataset_name', header: 'Dataset' },
      {
        id: 'mode_split',
        header: 'Mode / Split',
        cell: ({ row }: { row: { original: Resource } }) =>
          `${String(row.original.baseline_mode)} / ${String(row.original.split)}`,
      },
      {
        accessorKey: 'provenance_tier',
        header: text('Nguồn gốc', 'Provenance'),
        cell: ({ row }: { row: { original: Resource } }) => (
          <Badge variant={qualityVariant(row.original.provenance_tier)}>
            {String(row.original.provenance_tier)}
          </Badge>
        ),
      },
      {
        accessorKey: 'status',
        header: text('Trạng thái', 'Status'),
        cell: ({ row }: { row: { original: Resource } }) => {
          const ev = row.original;
          return (
            <div className="flex flex-col items-start gap-1">
              <Badge variant={qualityVariant(ev.status)}>{String(ev.status)}</Badge>
              {Boolean(ev.error_message) && (
                <div className="text-[12px] text-[var(--status-error-fg)]">{String(ev.error_message)}</div>
              )}
              {ev.status === 'FAILED' && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void runAction(async () => {
                      await adminRankingApi.startEvaluation(travel, {
                        eval_dataset_id: String(ev.eval_dataset_id),
                        config_version_id: ev.config_version_id ? String(ev.config_version_id) : undefined,
                        baseline_mode: String(ev.baseline_mode ?? 'HYBRID_V1'),
                        split: String(ev.split ?? 'VALIDATION'),
                      });
                      await refreshAll();
                      showToast(text('Đã chạy lại evaluation run.', 'Re-triggered evaluation run.'), 'success');
                    })
                  }
                >
                  {text('Chạy lại', 'Retry')}
                </Button>
              )}
            </div>
          );
        },
      },
      {
        id: 'ndcg',
        header: 'NDCG@10',
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => (
          <strong>{fmt(((row.original.metrics ?? {}) as Resource).ndcg_at_10, 4)}</strong>
        ),
      },
      {
        id: 'p10',
        header: 'P@10',
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) =>
          fmt(((row.original.metrics ?? {}) as Resource).precision_at_10, 4),
      },
      {
        id: 'recall10',
        header: 'Recall@10',
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => {
          const r10 = ((row.original.metrics ?? {}) as Resource).recall_at_10;
          return r10 == null ? '—' : fmt(r10, 4);
        },
      },
      {
        id: 'hit10',
        header: 'Hit@10',
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) =>
          fmt(((row.original.metrics ?? {}) as Resource).hit_rate_at_10, 4),
      },
      {
        id: 'coverage',
        header: 'Coverage',
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) =>
          fmtPct(((row.original.metrics ?? {}) as Resource).catalog_coverage),
      },
      {
        id: 'judged',
        header: 'Judged',
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => fmtPct(row.original.judged_coverage),
      },
      {
        id: 'violations',
        header: 'Hard Viol.',
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => {
          const v = Number(((row.original.metrics ?? {}) as Resource).hard_constraint_violations ?? 0);
          return <Badge variant={v === 0 ? 'success' : 'danger'}>{String(((row.original.metrics ?? {}) as Resource).hard_constraint_violations ?? '—')}</Badge>;
        },
      },
      {
        id: 'p95',
        header: 'p95 ms',
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) =>
          fmt(((row.original.metrics ?? {}) as Resource).latency_ms_p95, 1),
      },
    ],
    [busy, refreshAll, runAction, showToast, text, travel],
  );

  const tuningColumns = useMemo(
    () => [
      { accessorKey: 'dataset_name', header: 'Dataset' },
      {
        id: 'strategy',
        header: 'Strategy / Seed',
        cell: ({ row }: { row: { original: Resource } }) =>
          `${String(row.original.strategy)} · seed=${String(row.original.seed)}`,
      },
      {
        id: 'progress',
        header: text('Tiến độ', 'Progress'),
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) =>
          `${String(row.original.completed_trials)} / ${String(row.original.max_trials)}`,
      },
      {
        accessorKey: 'status',
        header: text('Trạng thái', 'Status'),
        cell: ({ row }: { row: { original: Resource } }) => {
          const tj = row.original;
          return (
            <div className="flex flex-col items-start gap-1">
              <Badge variant={qualityVariant(tj.status)}>{String(tj.status)}</Badge>
              {Boolean(tj.error_message) && (
                <div className="text-[12px] text-[var(--status-error-fg)]">{String(tj.error_message)}</div>
              )}
              {tj.status === 'FAILED' && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void runAction(async () => {
                      await adminRankingApi.startTuning(travel, {
                        eval_dataset_id: String(tj.eval_dataset_id),
                        strategy: String(tj.strategy ?? 'RANDOM'),
                        seed: Number(tj.seed ?? 42),
                        max_trials: Number(tj.max_trials ?? 12),
                        allow_demo_tuning: Boolean(tj.is_demo_run),
                      });
                      await refreshAll();
                      showToast(text('Đã chạy lại tuning job.', 'Re-triggered tuning job.'), 'success');
                    })
                  }
                >
                  {text('Chạy lại', 'Retry')}
                </Button>
              )}
            </div>
          );
        },
      },
      {
        id: 'demo',
        header: 'Demo?',
        cell: ({ row }: { row: { original: Resource } }) =>
          row.original.is_demo_run ? <Badge variant="warning">DEMO</Badge> : '—',
      },
      {
        id: 'draft',
        header: 'Draft Config',
        cell: ({ row }: { row: { original: Resource } }) =>
          row.original.best_config_version_id ? (
            <ShortId value={row.original.best_config_version_id} prefixHash={false} showCopy={false} />
          ) : (
            '—'
          ),
      },
      {
        id: 'actions',
        header: 'Trials',
        enableSorting: false,
        meta: { align: 'right', stickyRight: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              void runAction(async () => {
                const res = await adminRankingApi.listTuningTrials(travel, String(row.original.tuning_job_id));
                setSelectedTrials(res.items ?? []);
              })
            }
          >
            {text('Xem trials', 'View trials')}
          </Button>
        ),
      },
    ],
    [busy, refreshAll, runAction, showToast, text, travel],
  );

  const trialColumns = useMemo(
    () => [
      {
        accessorKey: 'trial_no',
        header: 'Trial',
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => `#${String(row.original.trial_no)}`,
      },
      {
        id: 'weights',
        header: 'Weights (B/C/F/X)',
        cell: ({ row }: { row: { original: Resource } }) => {
          const w = (row.original.candidate_weights ?? {}) as Resource;
          return (
            <span className="tabular-nums whitespace-nowrap">
              {`${fmt(w.basic, 3)} / ${fmt(w.content, 3)} / ${fmt(w.collaborative, 3)} / ${fmt(w.context, 3)}`}
            </span>
          );
        },
      },
      {
        id: 'subparams',
        header: 'Sub-params',
        cell: ({ row }: { row: { original: Resource } }) => {
          const sp = (row.original.candidate_sub_params ?? {}) as Resource;
          return `m=${String(sp.rating_m)}, d=${String(sp.distance_scale_km)}km`;
        },
      },
      {
        accessorKey: 'ndcg_at_10',
        header: 'NDCG@10',
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => <strong>{fmt(row.original.ndcg_at_10, 4)}</strong>,
      },
      {
        accessorKey: 'precision_at_10',
        header: 'P@10',
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => fmt(row.original.precision_at_10, 4),
      },
      {
        accessorKey: 'hard_violations',
        header: 'Hard Viol.',
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => String(row.original.hard_violations),
      },
      {
        id: 'guardrails',
        header: 'Guardrails',
        cell: ({ row }: { row: { original: Resource } }) => (
          <Badge variant={row.original.guardrails_passed ? 'success' : 'danger'}>
            {row.original.guardrails_passed ? 'PASS' : 'FAIL'}
          </Badge>
        ),
      },
    ],
    [],
  );

  const cfJobColumns = useMemo(
    () => [
      {
        id: 'job',
        header: 'Job',
        cell: ({ row }: { row: { original: Resource } }) => (
          <ShortId value={row.original.job_id} prefixHash={false} showCopy={false} />
        ),
      },
      {
        accessorKey: 'status',
        header: text('Trạng thái', 'Status'),
        cell: ({ row }: { row: { original: Resource } }) => {
          const j = row.original;
          return (
            <div className="flex flex-col items-start gap-1">
              <Badge variant={qualityVariant(j.status)}>{String(j.status)}</Badge>
              {Boolean(j.error_message) && (
                <div className="text-[12px] text-[var(--status-error-fg)]">{String(j.error_message)}</div>
              )}
              {j.status === 'FAILED' && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void runAction(async () => {
                      await adminRankingApi.enqueueCfBuild(travel, { lambda: 10.0, top_k: 100 });
                      await refreshAll();
                      showToast(text('Đã chạy lại CF build job.', 'Re-queued CF build job.'), 'success');
                    })
                  }
                >
                  {text('Chạy lại', 'Retry')}
                </Button>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: 'progress_pct',
        header: text('Tiến độ', 'Progress'),
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => `${String(row.original.progress_pct)}%`,
      },
      {
        id: 'created',
        header: text('Tạo lúc', 'Created'),
        cell: ({ row }: { row: { original: Resource } }) => (
          <span className="tabular-nums">{String(row.original.created_at ?? '').slice(0, 19)}</span>
        ),
      },
    ],
    [busy, refreshAll, runAction, showToast, text, travel],
  );

  const cfArtifactColumns = useMemo(
    () => [
      {
        accessorKey: 'version_tag',
        header: 'Artifact',
        cell: ({ row }: { row: { original: Resource } }) => (
          <code className="rounded bg-[var(--color-surface-subtle)] px-1.5 py-0.5 text-[12px]">
            {String(row.original.version_tag)}
          </code>
        ),
      },
      {
        id: 'counts',
        header: 'Users / Items / Edges',
        meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) =>
          `${String(row.original.user_count)} / ${String(row.original.item_count)} / ${String(row.original.edge_count)}`,
      },
      {
        id: 'status',
        header: 'Lifecycle / Quality',
        cell: ({ row }: { row: { original: Resource } }) =>
          `${String(row.original.lifecycle_status)} / ${String(row.original.quality_status)}`,
      },
      {
        id: 'actions',
        header: text('Hành động', 'Action'),
        enableSorting: false,
        meta: { align: 'right', stickyRight: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) =>
          row.original.lifecycle_status === 'DRAFT' ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                void runAction(async () => {
                  await adminRankingApi.validateCfArtifact(travel, String(row.original.artifact_id));
                  await refreshAll();
                  showToast(
                    text('Đã kiểm tra checksum và validate CF artifact.', 'Validated CF artifact checksum.'),
                    'success',
                  );
                })
              }
            >
              Validate
            </Button>
          ) : null,
      },
    ],
    [busy, refreshAll, runAction, showToast, text, travel],
  );

  const configColumns = useMemo(
    () => [
      {
        accessorKey: 'version_tag',
        header: text('Tag / Tên', 'Tag / Name'),
        cell: ({ row }: { row: { original: Resource } }) => (
          <div className="flex flex-col gap-0.5">
            <strong className="font-semibold text-[var(--color-heading)]">{String(row.original.version_tag)}</strong>
            <span className="text-[12px] text-[var(--color-text-secondary)]">{String(row.original.name)}</span>
          </div>
        ),
      },
      {
        id: 'weights',
        header: 'Weights (B/C/F/X)',
        cell: ({ row }: { row: { original: Resource } }) => {
          const w = (row.original.weights ?? {}) as Resource;
          return (
            <span className="tabular-nums whitespace-nowrap">
              {`${fmt(w.basic, 2)} / ${fmt(w.content, 2)} / ${fmt(w.collaborative, 2)} / ${fmt(w.context, 2)}`}
            </span>
          );
        },
      },
      {
        accessorKey: 'lifecycle_status',
        header: 'Lifecycle',
        cell: ({ row }: { row: { original: Resource } }) => (
          <Badge variant={qualityVariant(row.original.lifecycle_status)}>
            {String(row.original.lifecycle_status)}
          </Badge>
        ),
      },
      {
        accessorKey: 'quality_status',
        header: 'Quality',
        cell: ({ row }: { row: { original: Resource } }) => (
          <Badge variant={qualityVariant(row.original.quality_status)}>
            {String(row.original.quality_status)}
          </Badge>
        ),
      },
      {
        id: 'actions',
        header: text('Hành động', 'Actions'),
        enableSorting: false,
        meta: { align: 'right', stickyRight: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => {
          const c = row.original;
          const id = String(c.config_version_id);
          return (
            <div className="flex items-center justify-end gap-1.5">
              {c.lifecycle_status === 'DRAFT' && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void runAction(async () => {
                      const payload: Record<string, unknown> = {};
                      if (validateEvalRunId) payload.evaluation_run_id = validateEvalRunId;
                      if (validateReviewerNote.trim()) payload.reviewer_note = validateReviewerNote.trim();
                      await adminRankingApi.validateConfig(travel, id, payload);
                      await refreshAll();
                      showToast(text('Đã validate cấu hình.', 'Configuration validated.'), 'success');
                    })
                  }
                >
                  Validate
                </Button>
              )}
              {c.lifecycle_status !== 'DRAFT' && c.lifecycle_status !== 'ACTIVE' && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    if (!activateReason.trim()) {
                      setError(text('Vui lòng nhập lý do Activate.', 'Please enter an activation reason.'));
                      return;
                    }
                    setActivateTarget(c);
                  }}
                >
                  Activate
                </Button>
              )}
            </div>
          );
        },
      },
    ],
    [activateReason, busy, refreshAll, runAction, showToast, text, travel, validateEvalRunId, validateReviewerNote],
  );

  const deploymentColumns = useMemo(
    () => [
      {
        id: 'deployment',
        header: 'Deployment',
        cell: ({ row }: { row: { original: Resource } }) => {
          const d = row.original;
          const depId = String(d.deployment_id);
          const isActive = !d.deactivated_at;
          return (
            <div className="flex items-center gap-2">
              <ShortId value={depId} prefixHash={false} showCopy={false} />
              {isActive && <Badge variant="success">ACTIVE</Badge>}
            </div>
          );
        },
      },
      { accessorKey: 'config_version_tag', header: 'Config' },
      {
        id: 'quality',
        header: 'Quality / Demo',
        cell: ({ row }: { row: { original: Resource } }) =>
          `${String(row.original.quality_status)}${row.original.is_demo_activation ? ' · DEMO' : ''}`,
      },
      {
        id: 'activated_at',
        header: text('Kích hoạt lúc', 'Activated At'),
        cell: ({ row }: { row: { original: Resource } }) => (
          <span className="tabular-nums">{String(row.original.activated_at ?? '').slice(0, 19)}</span>
        ),
      },
      { accessorKey: 'reason', header: text('Lý do', 'Reason') },
      {
        id: 'actions',
        header: 'Rollback',
        enableSorting: false,
        meta: { align: 'right', stickyRight: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) =>
          row.original.deactivated_at ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => setRollbackTarget(row.original)}
            >
              Rollback
            </Button>
          ) : null,
      },
    ],
    [busy, text],
  );

  return (
    <section
      className="ark-root flex flex-col gap-5 text-[14px] leading-[20px]"
      aria-labelledby="ark-heading"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--color-border)] pb-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id="ark-heading" className="m-0 text-[22px] leading-[28px] font-bold text-[var(--color-heading)]">
            {text(
              'Quản trị Recommendation Ranking (Hybrid B/C/F/X)',
              'Recommendation Ranking Admin (Hybrid B/C/F/X)',
            )}
          </h2>
          <p className="m-0 text-[13px] leading-[19px] text-[var(--color-text-secondary)]">
            {text(
              'Playground không làm ô nhiễm analytics · Dataset & Labeling · Evaluation & Tuning · Config/CF Registry & Rollback · Operational Analytics.',
              'Isolated Playground · Dataset & Labeling · Evaluation & Tuning · Config/CF Registry & Rollback · Operational Analytics.',
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy}
            icon="refresh"
            onClick={() =>
              void runAction(async () => {
                await adminRankingApi.syncProjections(travel);
                await refreshAll();
                showToast(
                  text(
                    'Đã đồng bộ projection từ Catalog/Community/Identity/Trip và tính lại cohort snapshot.',
                    'Synced projections and recomputed cohort snapshots.',
                  ),
                  'success',
                );
              })
            }
          >
            {text('Đồng bộ Projection & Cohort', 'Sync Projections & Cohorts')}
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void refreshAll()}>
            {text('Làm mới', 'Refresh')}
          </Button>
        </div>
      </div>

      {activeDeployment && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-[13px]"
        >
          <strong>Active Deployment:</strong>
          <code className="rounded bg-[var(--color-surface-subtle)] px-1.5 py-0.5 text-[12px]">
            {String(activeDeployment.config_version_tag)}
          </code>
          <span>· {text('Trạng thái chất lượng:', 'Quality:')}</span>
          <Badge variant={qualityVariant(activeDeployment.quality_status)}>
            {String(activeDeployment.quality_status)}
          </Badge>
          {Boolean(activeDeployment.is_demo_activation) && (
            <Badge variant="warning">DEMO ACTIVATION</Badge>
          )}
          <span>· {text('Lý do:', 'Reason:')} {String(activeDeployment.reason ?? '—')}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[12px] border border-[var(--status-error-fg)] bg-[var(--status-error-bg)] px-4 py-3 font-medium text-[var(--status-error-fg)]"
        >
          <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <Tabs value={tab} onValueChange={v => setTab(v as AdminTab)}>
        <TabsList aria-label={text('Phân hệ quản trị Recommendation', 'Recommendation admin sections')}>
          <TabsTrigger value="playground">{text('A. Ranking Playground', 'A. Ranking Playground')}</TabsTrigger>
          <TabsTrigger value="datasets">{text('B. Dataset & Labeling', 'B. Dataset & Labeling')}</TabsTrigger>
          <TabsTrigger value="eval">{text('C. Evaluation & Tuning', 'C. Evaluation & Tuning')}</TabsTrigger>
          <TabsTrigger value="registry">{text('D. Config, CF & Deployment', 'D. Config, CF & Deployment')}</TabsTrigger>
          <TabsTrigger value="analytics">{text('E. Operational Analytics', 'E. Operational Analytics')}</TabsTrigger>
        </TabsList>

        {/* ── TAB A: RANKING PLAYGROUND ── */}
        <TabsContent value="playground">
          <div className="flex flex-col gap-4 pt-2">
            <Card kind="panel" className="ark-card">
              <CardHeader>
                <CardTitle>{text('A. Ranking Playground & So sánh cấu hình (is_admin_test = true)', 'A. Ranking Playground & Config Comparison (is_admin_test = true)')}</CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={e => void handleRunPlayground(e)} className="flex flex-col gap-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <FormField id="pg-config-a" label={text('Config chính (A)', 'Primary Config (A)')}>
                      <Select value={pgConfigA || NONE_SENTINEL} onValueChange={v => setPgConfigA(v === NONE_SENTINEL ? '' : v)}>
                        <SelectTrigger id="pg-config-a"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE_SENTINEL}>{text('Active deployment hiện tại', 'Current active deployment')}</SelectItem>
                          {configs.map(c => (
                            <SelectItem key={String(c.config_version_id)} value={String(c.config_version_id)}>
                              {`${String(c.version_tag)} (${String(c.lifecycle_status)} / ${String(c.quality_status)})`}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormField>

                    <FormField id="pg-config-b" label={text('So sánh với Config (B)', 'Compare with Config (B)')}>
                      <Select value={pgConfigB || NONE_SENTINEL} onValueChange={v => setPgConfigB(v === NONE_SENTINEL ? '' : v)}>
                        <SelectTrigger id="pg-config-b"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE_SENTINEL}>{text('Không so sánh', 'No comparison')}</SelectItem>
                          {configs.map(c => (
                            <SelectItem key={String(c.config_version_id)} value={String(c.config_version_id)}>
                              {`${String(c.version_tag)} (${String(c.lifecycle_status)})`}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormField>

                    <FormField id="pg-dest" label={text('Phạm vi điểm đến', 'Destination scope')}>
                      <Select value={pgDestId || NONE_SENTINEL} onValueChange={v => setPgDestId(v === NONE_SENTINEL ? '' : v)}>
                        <SelectTrigger id="pg-dest"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE_SENTINEL}>{text('Toàn quốc', 'All Vietnam')}</SelectItem>
                          {destinations.map(d => {
                            const id = String(d.destination_id ?? d.id);
                            return <SelectItem key={id} value={id}>{String(d.name ?? d.name_vi)}</SelectItem>;
                          })}
                        </SelectContent>
                      </Select>
                    </FormField>

                    <FormField id="pg-cat" label={text('Danh mục (lọc cứng)', 'Category (hard filter)')}>
                      <Select value={pgCatId || NONE_SENTINEL} onValueChange={v => setPgCatId(v === NONE_SENTINEL ? '' : v)}>
                        <SelectTrigger id="pg-cat"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE_SENTINEL}>{text('Tất cả danh mục', 'All categories')}</SelectItem>
                          {categories.map(c => {
                            const id = String(c.category_id ?? c.id);
                            return <SelectItem key={id} value={id}>{String(c.name ?? c.name_vi)}</SelectItem>;
                          })}
                        </SelectContent>
                      </Select>
                    </FormField>

                    <FormField id="pg-soft-tags" label={text('Nhãn ưu tiên mềm (dấu phẩy)', 'Soft preference tags (comma-separated)')}>
                      <Input id="pg-soft-tags" value={pgSoftTags} onChange={e => setPgSoftTags(e.target.value)} placeholder="quiet, sea_view, heritage" />
                    </FormField>

                    <FormField id="pg-max-budget" label={text('Ngân sách tối đa (VND/người)', 'Hard max budget (VND/person)')}>
                      <Input id="pg-max-budget" type="number" min={0} value={pgMaxBudget} onChange={e => setPgMaxBudget(e.target.value)} placeholder={text('Trống = không giới hạn', 'Blank = unlimited')} />
                    </FormField>

                    <FormField id="pg-lat" label="Origin Lat">
                      <Input id="pg-lat" type="number" step="any" value={pgOriginLat} onChange={e => setPgOriginLat(e.target.value)} placeholder="16.0544" />
                    </FormField>

                    <FormField id="pg-lon" label="Origin Lon">
                      <Input id="pg-lon" type="number" step="any" value={pgOriginLon} onChange={e => setPgOriginLon(e.target.value)} placeholder="108.2022" />
                    </FormField>

                    <FormField id="pg-max-dist" label={text('Khoảng cách tối đa (km)', 'Hard max distance (km)')}>
                      <Input id="pg-max-dist" type="number" step="any" min={0.1} value={pgMaxDist} onChange={e => setPgMaxDist(e.target.value)} placeholder="5" />
                    </FormField>

                    <FormField id="pg-top-n" label="Top N (1..50)">
                      <Input id="pg-top-n" type="number" min={1} max={50} value={pgTopN} onChange={e => setPgTopN(e.target.value)} />
                    </FormField>
                  </div>
                  <div>
                    <Button type="submit" variant="primary" disabled={busy}>
                      {text('Chạy Playground Debug', 'Run Playground Debug')}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>

            {pgResult && (() => {
              const primary = (pgResult.primary ?? {}) as Resource;
              const manifest = (primary.deployment_manifest ?? {}) as Resource;
              const items = (primary.items as Resource[]) ?? [];
              const exCounts = (primary.exclusion_counts as Record<string, number>) ?? {};
              const diff = (pgResult.rank_diff as Resource[]) ?? [];
              return (
                <Card kind="panel" className="ark-card">
                  <CardHeader>
                    <CardTitle>
                      {text(
                        `Kết quả Debug · Quét: ${String(primary.total_scanned ?? 0)} → Qua lọc cứng: ${String(primary.passed_hard_filters ?? 0)} → Trả về: ${String(primary.returned_count ?? 0)} · Độ trễ: ${String(primary.latency_ms ?? 0)} ms`,
                        `Debug Result · Scanned: ${String(primary.total_scanned ?? 0)} → Passed: ${String(primary.passed_hard_filters ?? 0)} → Returned: ${String(primary.returned_count ?? 0)} · Latency: ${String(primary.latency_ms ?? 0)} ms`,
                      )}
                    </CardTitle>
                    <p className="m-0 text-[12px] text-[var(--color-text-secondary)]">
                      Config: <code>{String(manifest.config_version_tag ?? '—')}</code> · Quality: <strong>{String(manifest.quality_status ?? '—')}</strong> · Cohort: <code>{String(manifest.cohort_snapshot_version ?? '—')}</code> · CF: <code>{String(manifest.cf_artifact_version ?? 'UNAVAILABLE')}</code> · Fallback: <strong>{String(primary.fallback_used)}</strong> ({String(primary.fallback_reason ?? 'NONE')})
                    </p>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-4">
                    {Object.keys(exCounts).length > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-[12px]">{text('Bị loại do lọc cứng:', 'Hard Filter Exclusions:')}</strong>
                        {Object.entries(exCounts).map(([code, cnt]) => (
                          <Badge key={code} variant="warning">{`${code}: ${cnt}`}</Badge>
                        ))}
                      </div>
                    )}

                    <DataTable
                      ariaLabel={text('Bảng kết quả xếp hạng Playground', 'Playground ranking results')}
                      data={items}
                      columns={pgColumns}
                      getRowId={r => String(r.place_id)}
                      paginationMode="none"
                    />

                    {diff.length > 0 && (
                      <div className="flex flex-col gap-2">
                        <h3 className="m-0 text-[15px] font-bold text-[var(--color-heading)]">
                          {text('So sánh thứ hạng Config A vs Config B', 'Rank Diff: Config A vs Config B')}
                        </h3>
                        <DataTable
                          ariaLabel={text('Bảng so sánh thứ hạng', 'Rank comparison table')}
                          data={diff}
                          columns={diffColumns}
                          getRowId={r => String(r.place_id)}
                          paginationMode="none"
                        />
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })()}
          </div>
        </TabsContent>

        {/* ── TAB B: DATASET & LABELING ── */}
        <TabsContent value="datasets">
          <div className="flex flex-col gap-4 pt-2">
            <Card kind="panel" className="ark-card">
              <details open className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[15px] font-bold text-[var(--color-heading)]">
                  <span>
                    {text(
                      'Hướng dẫn chấm nhãn Relevance (0–3 & Không đủ thông tin) · Đọc trước khi chấm',
                      'Relevance Labeling Guidelines (0–3 & Insufficient Info)',
                    )}
                  </span>
                  <Icon name="chevronDown" size={16} className="shrink-0 transition-transform group-open:rotate-180" />
                </summary>
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <div className="flex flex-col gap-1.5 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3">
                    <Badge variant="success">{text('3 — Rất phù hợp', '3 — Highly Relevant')}</Badge>
                    <p className="m-0 text-[12px] text-[var(--color-text-secondary)]">
                      {text('Khớp xuất sắc cả điều kiện cứng lẫn sở thích/ngữ cảnh; xứng đáng Top 1–3.', 'Strong match across hard filters and context; Top 1–3.')}
                    </p>
                  </div>
                  <div className="flex flex-col gap-1.5 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3">
                    <Badge variant="success">{text('2 — Phù hợp', '2 — Relevant')}</Badge>
                    <p className="m-0 text-[12px] text-[var(--color-text-secondary)]">
                      {text('Đúng yêu cầu chính, hợp lý trong Top 5–10 (ngưỡng dương P@K / Recall@K).', 'Fits main intent, reasonable in Top 5–10 (positive label).')}
                    </p>
                  </div>
                  <div className="flex flex-col gap-1.5 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3">
                    <Badge variant="warning">{text('1 — Tạm được', '1 — Marginal')}</Badge>
                    <p className="m-0 text-[12px] text-[var(--color-text-secondary)]">
                      {text('Đúng lọc cứng nhưng mức liên quan yếu; chỉ nên xuất hiện cuối danh sách.', 'Meets hard filters but weak relevance.')}
                    </p>
                  </div>
                  <div className="flex flex-col gap-1.5 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3">
                    <Badge variant="danger">{text('0 — Không phù hợp', '0 — Irrelevant')}</Badge>
                    <p className="m-0 text-[12px] text-[var(--color-text-secondary)]">
                      {text('Lạc ý định người dùng, sai ngữ cảnh hoặc không đáng gợi ý.', 'Off-intent or unsuitable for the query.')}
                    </p>
                  </div>
                  <div className="flex flex-col gap-1.5 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3">
                    <Badge variant="neutral">{text('? — Thiếu thông tin', '? — Insufficient Info')}</Badge>
                    <p className="m-0 text-[12px] text-[var(--color-text-secondary)]">
                      {text('Thiếu mô tả/giá/địa chỉ nên không ép thành 0; tách khỏi mẫu đánh giá.', 'Missing metadata; excluded from denominator instead of forcing 0.')}
                    </p>
                  </div>
                </div>
                <p className="mt-3 mb-0 text-[12px] text-[var(--color-text-secondary)]">
                  {text(
                    'Chống rò rỉ dữ liệu: VALIDATION chỉ dùng cho tuning; TEST (Holdout) chỉ dùng đánh giá độc lập. Các scenario_group tách rời hoàn toàn giữa hai tập.',
                    'Leakage prevention: VALIDATION is for tuning only; TEST (holdout) is strictly for independent evaluation with disjoint scenario_group.',
                  )}
                </p>
              </details>
            </Card>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <Card kind="panel" className="ark-card">
                <CardHeader>
                  <CardTitle>{text('Tạo phiên bản Evaluation Dataset', 'Create Evaluation Dataset')}</CardTitle>
                </CardHeader>
                <CardContent>
                  <form onSubmit={e => void handleCreateDataset(e)} className="flex flex-col gap-4">
                    <FormField id="ds-name" label={text('Tên dataset', 'Dataset name')}>
                      <Input
                        id="ds-name"
                        value={dsName}
                        onChange={e => setDsName(e.target.value)}
                        required
                        placeholder="SmartTravel-Human-Benchmark-v1"
                      />
                    </FormField>
                    <FormField id="ds-tier" label={text('Phân loại nguồn gốc (Provenance Tier)', 'Provenance Tier')}>
                      <Select value={dsTier} onValueChange={v => setDsTier(v as typeof dsTier)}>
                        <SelectTrigger id="ds-tier"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="HUMAN_LABELED">
                            {text('HUMAN_LABELED (Người chấm thực tế)', 'HUMAN_LABELED (Human reviewers)')}
                          </SelectItem>
                          <SelectItem value="REAL_BEHAVIORAL">
                            {text('REAL_BEHAVIORAL (Hành vi thực tế)', 'REAL_BEHAVIORAL (Real behavior)')}
                          </SelectItem>
                          <SelectItem value="SYNTHETIC_FIXTURE">
                            {text('SYNTHETIC_FIXTURE (Chỉ kiểm chức năng)', 'SYNTHETIC_FIXTURE (Functional only)')}
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </FormField>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="primary"
                        disabled={busy}
                        onClick={() =>
                          void runAction(async () => {
                            const created = await adminRankingApi.createLabelingPool(travel, {
                              name: dsName.trim() || undefined,
                              candidates_per_query: 8,
                            });
                            setDsName('');
                            setQueueSplitFilter('ALL');
                            setQueueStatusFilter('UNLABELED');
                            setQueueQueryFilter('ALL');
                            await refreshAll();
                            await loadDatasetDetail(String(created.eval_dataset_id));
                            showToast(
                              text(
                                'Đã tạo bộ đánh giá con người từ DB thật (nhãn trống, tách VALIDATION/TEST).',
                                'Created blank human labeling pool from live DB (VALIDATION/TEST split).',
                              ),
                              'success',
                            );
                          })
                        }
                      >
                        {text('Tạo bộ chấm nhãn từ DB thật', 'Create human pool from DB')}
                      </Button>
                      <Button type="submit" variant="outline" disabled={busy}>
                        {text('Tạo Dataset rỗng (DRAFT)', 'Create empty DRAFT')}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          void runAction(async () => {
                            const seeded = await adminRankingApi.seedFixtureDataset(travel);
                            await refreshAll();
                            await loadDatasetDetail(String(seeded.eval_dataset_id));
                            showToast(
                              text(
                                'Đã tạo SYNTHETIC_FIXTURE kiểm chức năng pipeline.',
                                'Seeded SYNTHETIC_FIXTURE for functional pipeline checks.',
                              ),
                              'success',
                            );
                          })
                        }
                      >
                        {text('Tạo Fixture (Synthetic)', 'Seed Synthetic Fixture')}
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>

              <Card kind="panel" className="ark-card">
                <CardHeader>
                  <CardTitle>{text(`Danh sách Dataset Versions (${datasets.length})`, `Dataset Versions (${datasets.length})`)}</CardTitle>
                </CardHeader>
                <CardContent>
                  <DataTable
                    ariaLabel={text('Danh sách dataset đánh giá', 'Evaluation datasets table')}
                    data={datasets}
                    columns={datasetColumns}
                    getRowId={r => String(r.eval_dataset_id)}
                    paginationMode="none"
                    emptyTitle={text('Chưa có dataset đánh giá nào', 'No evaluation datasets yet')}
                    emptyDescription={text(
                      'Bấm "Tạo bộ chấm nhãn từ DB thật" để bắt đầu chấm.',
                      'Click "Create human pool from DB" to begin labeling.',
                    )}
                  />
                </CardContent>
              </Card>
            </div>

            {selectedDatasetDetail && (() => {
              const allJudgments = (selectedDatasetDetail.judgments as Resource[]) ?? [];
              const totalRows = Number(selectedDatasetDetail.row_count ?? allJudgments.length);
              const labeledCnt = Number(selectedDatasetDetail.labeled_count ?? 0);
              const insuffCnt = Number(selectedDatasetDetail.insufficient_info_count ?? 0);
              const unlabeledCnt = Number(
                selectedDatasetDetail.unlabeled_count ?? Math.max(0, totalRows - labeledCnt - insuffCnt),
              );
              const donePct = totalRows > 0 ? Math.round(((labeledCnt + insuffCnt) / totalRows) * 100) : 0;
              const isDraft = selectedDatasetDetail.status === 'DRAFT';

              const uniqueQueries = Array.from(new Set(allJudgments.map(j => String(j.query_id))));
              const filteredJudgments = allJudgments.filter(j => {
                const jStatus = String(j.judgment_status ?? (j.relevance_grade != null ? 'LABELED' : 'UNLABELED'));
                if (queueSplitFilter !== 'ALL' && String(j.split) !== queueSplitFilter) return false;
                if (queueStatusFilter !== 'ALL' && jStatus !== queueStatusFilter) return false;
                if (queueQueryFilter !== 'ALL' && String(j.query_id) !== queueQueryFilter) return false;
                return true;
              });

              const grouped = new Map<string, Resource[]>();
              for (const j of filteredJudgments) {
                const qid = String(j.query_id);
                const list = grouped.get(qid) ?? [];
                list.push(j);
                grouped.set(qid, list);
              }

              const catNameById = new Map(categories.map(c => [String(c.category_id ?? c.id), String(c.name ?? c.name_vi ?? '')]));
              const destNameById = new Map(destinations.map(d => [String(d.destination_id ?? d.id), String(d.name ?? d.name_vi ?? '')]));
              const geoNameById = new Map(geoUnits.map(g => [String(g.geographic_unit_id ?? g.id), String(g.name ?? g.name_vi ?? '')]));
              const catalogById = new Map(catalogPlaces.map(p => [String(p.place_id ?? p.id), p]));

              return (
                <Card kind="panel" className="ark-card">
                  <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <CardTitle>Dataset: {String(selectedDatasetDetail.name)}</CardTitle>
                        <Badge variant={qualityVariant(selectedDatasetDetail.status)}>
                          {String(selectedDatasetDetail.status)}
                        </Badge>
                        <Badge variant={qualityVariant(selectedDatasetDetail.provenance_tier)}>
                          {String(selectedDatasetDetail.provenance_tier)}
                        </Badge>
                      </div>
                      <p className="m-0 text-[12px] text-[var(--color-text-secondary)] tabular-nums">
                        {text(
                          `Đã chấm (0–3): ${labeledCnt} · Thiếu thông tin: ${insuffCnt} · Chưa chấm: ${unlabeledCnt} · Tổng: ${totalRows} (${donePct}%)`,
                          `Labeled (0–3): ${labeledCnt} · Insuff. info: ${insuffCnt} · Unlabeled: ${unlabeledCnt} · Total: ${totalRows} (${donePct}%)`,
                        )}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {isDraft && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={busy || labeledCnt === 0}
                          onClick={() =>
                            void runAction(async () => {
                              await adminRankingApi.freezeDataset(travel, selectedDatasetId);
                              await refreshAll();
                              await loadDatasetDetail(selectedDatasetId);
                              showToast(
                                text(
                                  'Đã Freeze dataset! Chuyển sang Tab C để Tuning/Eval.',
                                  'Dataset frozen! Proceed to Tab C for Tuning/Eval.',
                                ),
                                'success',
                              );
                            })
                          }
                        >
                          {`Freeze Dataset (${labeledCnt}/${totalRows})`}
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          void runAction(async () => {
                            const ex = await adminRankingApi.exportDataset(travel, selectedDatasetId, 'CSV');
                            setExportOutput(ex.content);
                          })
                        }
                      >
                        Export CSV
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          void runAction(async () => {
                            const ex = await adminRankingApi.exportDataset(travel, selectedDatasetId, 'JSONL');
                            setExportOutput(ex.content);
                          })
                        }
                      >
                        Export JSONL
                      </Button>
                    </div>
                  </CardHeader>

                  <CardContent className="flex flex-col gap-4">
                    <progress
                      value={donePct}
                      max={100}
                      aria-label={text(`Tiến độ chấm nhãn ${donePct}%`, `Labeling progress ${donePct}%`)}
                      className="h-2 w-full overflow-hidden rounded-full accent-[var(--color-link)]"
                    />

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <FormField id="lbl-split-filter" label={text('Lọc tập (Split)', 'Split Filter')}>
                        <Select value={queueSplitFilter} onValueChange={v => setQueueSplitFilter(v as typeof queueSplitFilter)}>
                          <SelectTrigger id="lbl-split-filter"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="ALL">{text('Tất cả Split', 'All Splits')}</SelectItem>
                            <SelectItem value="VALIDATION">VALIDATION</SelectItem>
                            <SelectItem value="TEST">TEST (Holdout)</SelectItem>
                            <SelectItem value="TRAIN">TRAIN</SelectItem>
                          </SelectContent>
                        </Select>
                      </FormField>

                      <FormField id="lbl-status-filter" label={text('Trạng thái chấm', 'Labeling Status')}>
                        <Select value={queueStatusFilter} onValueChange={v => setQueueStatusFilter(v as typeof queueStatusFilter)}>
                          <SelectTrigger id="lbl-status-filter"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="ALL">{text(`Tất cả (${totalRows})`, `All (${totalRows})`)}</SelectItem>
                            <SelectItem value="UNLABELED">{text(`Chưa chấm (${unlabeledCnt})`, `Unlabeled (${unlabeledCnt})`)}</SelectItem>
                            <SelectItem value="LABELED">{text(`Đã chấm 0–3 (${labeledCnt})`, `Labeled 0–3 (${labeledCnt})`)}</SelectItem>
                            <SelectItem value="INSUFFICIENT_INFO">{text(`Thiếu thông tin (${insuffCnt})`, `Insufficient info (${insuffCnt})`)}</SelectItem>
                          </SelectContent>
                        </Select>
                      </FormField>

                      <FormField id="lbl-query-filter" label={text('Chọn truy vấn (Query)', 'Query')}>
                        <Select value={queueQueryFilter} onValueChange={setQueueQueryFilter}>
                          <SelectTrigger id="lbl-query-filter"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="ALL">{text(`Tất cả ${uniqueQueries.length} truy vấn`, `All ${uniqueQueries.length} queries`)}</SelectItem>
                            {uniqueQueries.map(q => (
                              <SelectItem key={q} value={q}>{q}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </FormField>
                    </div>

                    {grouped.size === 0 ? (
                      <p role="status" className="m-0 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-4 py-3 text-[13px] text-[var(--color-text-secondary)]">
                        {text(
                          'Không có mục nào khớp bộ lọc hiện tại.',
                          'No judgments match the active filters.',
                        )}
                      </p>
                    ) : (
                      <div className="flex flex-col gap-4">
                        {Array.from(grouped.entries()).map(([qid, items]) => {
                          const sample = items[0];
                          const req = (sample.request_payload as Resource) ?? {};
                          const reqCats = Array.isArray(req.category_ids)
                            ? (req.category_ids as string[]).map(cid => catNameById.get(cid) || cid)
                            : [];
                          const reqDest = req.destination_id
                            ? destNameById.get(String(req.destination_id)) || String(req.destination_id)
                            : '';
                          const softPrefs =
                            req.soft_preferences && typeof req.soft_preferences === 'object'
                              ? Object.keys(req.soft_preferences as Record<string, unknown>)
                              : [];
                          const originObj =
                            req.origin && typeof req.origin === 'object'
                              ? (req.origin as Record<string, unknown>)
                              : null;

                          return (
                            <div
                              key={qid}
                              className="ark-query-group flex flex-col gap-3 rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="flex flex-col gap-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <Badge variant={String(sample.split) === 'TEST' ? 'warning' : 'success'}>
                                      {String(sample.split)}
                                    </Badge>
                                    <strong className="text-[var(--color-heading)]">{qid}</strong>
                                    <span className="text-[12px] text-[var(--color-text-secondary)]">
                                      ({text('nhóm:', 'group:')} <code>{String(sample.scenario_group)}</code>)
                                    </span>
                                  </div>
                                  {Boolean(sample.notes) && (
                                    <p className="m-0 text-[13px] text-[var(--color-text-primary)]">
                                      {String(sample.notes)}
                                    </p>
                                  )}
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {reqDest && <Badge variant="neutral">{`${text('Điểm đến:', 'Dest:')} ${reqDest}`}</Badge>}
                                  {reqCats.length > 0 && (
                                    <Badge variant="neutral">{`${text('Danh mục:', 'Cat:')} ${reqCats.join(', ')}`}</Badge>
                                  )}
                                  {req.max_budget != null && (
                                    <Badge variant="neutral">
                                      {`${text('Ngân sách ≤', 'Budget ≤')} ${Number(req.max_budget).toLocaleString(locale === 'en' ? 'en-US' : 'vi-VN')} đ`}
                                    </Badge>
                                  )}
                                  {originObj && (
                                    <Badge variant="neutral">
                                      {`${Number(originObj.latitude).toFixed(3)}, ${Number(originObj.longitude).toFixed(3)}${req.max_distance_km != null ? ` · ≤ ${String(req.max_distance_km)} km` : ''}`}
                                    </Badge>
                                  )}
                                  {softPrefs.length > 0 && (
                                    <Badge variant="neutral">{`${text('Ưu tiên mềm:', 'Soft:')} ${softPrefs.join(', ')}`}</Badge>
                                  )}
                                </div>
                              </div>

                              <div className="flex flex-col gap-2.5">
                                {items.map(j => {
                                  const pid = String(j.place_id);
                                  const rawInfo = (j.place_info as Resource) ?? {};
                                  const catRec = catalogById.get(pid);
                                  const placeName = String(rawInfo.name || catRec?.name || catRec?.name_vi || pid);
                                  const placeAddress = String(rawInfo.address || catRec?.address || '').trim();
                                  const placeDesc = String(rawInfo.description || catRec?.description || '').trim();
                                  const placeLat =
                                    rawInfo.latitude != null
                                      ? Number(rawInfo.latitude)
                                      : catRec?.latitude != null
                                        ? Number(catRec.latitude)
                                        : null;
                                  const placeLon =
                                    rawInfo.longitude != null
                                      ? Number(rawInfo.longitude)
                                      : catRec?.longitude != null
                                        ? Number(catRec.longitude)
                                        : null;
                                  const geoAreaName = catRec?.geographic_unit_id
                                    ? geoNameById.get(String(catRec.geographic_unit_id)) ?? ''
                                    : '';
                                  const openingSummary = formatOpeningSummary(
                                    catRec?.opening_hours,
                                    text('ca', 'shifts'),
                                  );
                                  const distFromOriginKm =
                                    originObj && placeLat != null && placeLon != null && Number.isFinite(placeLat) && Number.isFinite(placeLon)
                                      ? haversineKm(Number(originObj.latitude), Number(originObj.longitude), placeLat, placeLon)
                                      : null;

                                  const jStatus = String(j.judgment_status ?? (j.relevance_grade != null ? 'LABELED' : 'UNLABELED'));
                                  const currentGrade = j.relevance_grade == null ? null : Number(j.relevance_grade);
                                  const rowKey = `${String(j.query_id)}:${pid}`;
                                  const isSaving = savingJudgmentKey === rowKey;
                                  const priceMinRaw = rawInfo.price_min ?? catRec?.price_min ?? catRec?.price;
                                  const priceMaxRaw = rawInfo.price_max ?? catRec?.price_max;
                                  const priceMin = priceMinRaw != null ? Number(priceMinRaw) : null;
                                  const priceMax = priceMaxRaw != null ? Number(priceMaxRaw) : null;
                                  const priceLabel =
                                    priceMin == null
                                      ? text('Chưa cập nhật', 'Not updated')
                                      : priceMin === 0 && (priceMax == null || priceMax === 0)
                                        ? text('Miễn phí', 'Free')
                                        : priceMax != null && priceMax !== priceMin
                                          ? `${priceMin.toLocaleString(locale === 'en' ? 'en-US' : 'vi-VN')} – ${priceMax.toLocaleString(locale === 'en' ? 'en-US' : 'vi-VN')} đ`
                                          : `${priceMin.toLocaleString(locale === 'en' ? 'en-US' : 'vi-VN')} đ`;
                                  const ratingAvgRaw = rawInfo.rating_avg ?? catRec?.rating_avg;
                                  const ratingCntRaw = rawInfo.rating_count ?? catRec?.review_count ?? 0;
                                  const rawCats =
                                    Array.isArray(rawInfo.category_ids) && rawInfo.category_ids.length > 0
                                      ? (rawInfo.category_ids as string[])
                                      : Array.isArray(catRec?.category_ids)
                                        ? (catRec.category_ids as string[])
                                        : [];
                                  const pCats = rawCats.map(cid => catNameById.get(cid)).filter(Boolean);
                                  const pTags = Array.isArray(rawInfo.tags) ? (rawInfo.tags as string[]).slice(0, 5) : [];

                                  return (
                                    <div
                                      key={String(j.judgment_id)}
                                      className={cn(
                                        'flex flex-col gap-3 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5',
                                        jStatus === 'LABELED' && 'border-l-4 border-l-[var(--status-success-fg)]',
                                        jStatus === 'INSUFFICIENT_INFO' && 'border-l-4 border-l-[var(--status-warning-fg)]',
                                      )}
                                    >
                                      <div className="flex flex-col gap-1">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <strong className="text-[var(--color-heading)]">{placeName}</strong>
                                          {pCats.map(cnName => (
                                            <Badge key={cnName} variant="neutral">{cnName}</Badge>
                                          ))}
                                          {geoAreaName && <Badge variant="neutral">{geoAreaName}</Badge>}
                                          {distFromOriginKm != null && (
                                            <Badge variant="success">
                                              {text('Cách tâm', 'Dist.')}{' '}
                                              {distFromOriginKm < 1
                                                ? `${Math.round(distFromOriginKm * 1000)} m`
                                                : `${distFromOriginKm.toFixed(2)} km`}
                                            </Badge>
                                          )}
                                          {Boolean(rawInfo.space_type) && rawInfo.space_type !== 'UNKNOWN' && (
                                            <Badge variant="neutral">{String(rawInfo.space_type)}</Badge>
                                          )}
                                        </div>
                                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[var(--color-text-secondary)]">
                                          <span>{placeAddress || text('Chưa có địa chỉ', 'No address')}</span>
                                          <span>· {priceLabel}</span>
                                          <span>
                                            ·{' '}
                                            {ratingAvgRaw != null
                                              ? `${Number(ratingAvgRaw).toFixed(1)}★ (${String(ratingCntRaw)})`
                                              : text('Chưa có đánh giá', 'No ratings')}
                                          </span>
                                          {openingSummary && <span>· {text('Giờ mở:', 'Hours:')} {openingSummary}</span>}
                                          {placeLat != null && placeLon != null && (
                                            <span>
                                              ·{' '}
                                              <a
                                                className="font-medium text-[var(--color-link)] underline"
                                                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(placeAddress ? `${placeName}, ${placeAddress}` : `${placeName} ${placeLat},${placeLon}`)}`}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                              >
                                                Google Maps ↗
                                              </a>
                                              {' · '}
                                              <a
                                                className="font-medium text-[var(--color-link)] underline"
                                                href={`https://www.openstreetmap.org/?mlat=${placeLat}&mlon=${placeLon}#map=16/${placeLat}/${placeLon}`}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                              >
                                                OSM ↗
                                              </a>
                                            </span>
                                          )}
                                        </div>
                                        {Boolean(placeDesc) && (
                                          <p className="m-0 text-[13px] text-[var(--color-text-primary)]">{placeDesc.slice(0, 240)}</p>
                                        )}
                                        {pTags.length > 0 && (
                                          <div className="text-[12px] text-[var(--color-text-secondary)]">Tags: {pTags.join(', ')}</div>
                                        )}
                                      </div>

                                      <div
                                        className="flex flex-wrap gap-1.5"
                                        role="group"
                                        aria-label={text(`Chấm điểm cho ${placeName}`, `Rate ${placeName}`)}
                                      >
                                        {[
                                          { grade: 0, label: text('0 · Không phù hợp', '0 · Irrelevant') },
                                          { grade: 1, label: text('1 · Tạm được', '1 · Marginal') },
                                          { grade: 2, label: text('2 · Phù hợp', '2 · Relevant') },
                                          { grade: 3, label: text('3 · Rất phù hợp', '3 · Highly relevant') },
                                        ].map(opt => {
                                          const selected = jStatus === 'LABELED' && currentGrade === opt.grade;
                                          return (
                                            <Button
                                              key={opt.grade}
                                              type="button"
                                              size="sm"
                                              variant={selected ? 'secondary' : 'outline'}
                                              aria-pressed={selected}
                                              disabled={!isDraft || isSaving}
                                              onClick={() => void handleQuickLabel(j, 'LABELED', opt.grade)}
                                            >
                                              {opt.label}
                                            </Button>
                                          );
                                        })}
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant={jStatus === 'INSUFFICIENT_INFO' ? 'secondary' : 'outline'}
                                          aria-pressed={jStatus === 'INSUFFICIENT_INFO'}
                                          disabled={!isDraft || isSaving}
                                          onClick={() => void handleQuickLabel(j, 'INSUFFICIENT_INFO', null)}
                                        >
                                          {text('? Không đủ thông tin', '? Insufficient info')}
                                        </Button>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {exportOutput && (
                      <div className="flex flex-col gap-2">
                        <h4 className="m-0 text-[14px] font-bold text-[var(--color-heading)]">
                          {text('Dữ liệu Export', 'Exported Data')}
                        </h4>
                        <pre className="m-0 max-h-72 overflow-auto rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3 text-[12px]">
                          {exportOutput}
                        </pre>
                      </div>
                    )}

                    {isDraft && (
                      <details className="rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4">
                        <summary className="cursor-pointer text-[14px] font-bold text-[var(--color-heading)]">
                          {text(
                            'Công cụ nâng cao: Thêm thủ công hoặc Import CSV / JSONL',
                            'Advanced tools: Manual upsert or CSV / JSONL import',
                          )}
                        </summary>
                        <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
                          <form onSubmit={e => void handleUpsertJudgment(e)} className="flex flex-col gap-3">
                            <h4 className="m-0 text-[14px] font-bold">{text('Thêm / sửa 1 dòng Judgment', 'Upsert 1 Judgment row')}</h4>
                            <FormField id="lbl-manual-qid" label="Query ID / Scenario">
                              <Input id="lbl-manual-qid" value={labelQueryId} onChange={e => setLabelQueryId(e.target.value)} required />
                            </FormField>
                            <FormField id="lbl-manual-split" label="Split">
                              <Select value={labelSplit} onValueChange={v => setLabelSplit(v as typeof labelSplit)}>
                                <SelectTrigger id="lbl-manual-split"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="TRAIN">TRAIN</SelectItem>
                                  <SelectItem value="VALIDATION">VALIDATION</SelectItem>
                                  <SelectItem value="TEST">TEST (Holdout)</SelectItem>
                                </SelectContent>
                              </Select>
                            </FormField>
                            <FormField id="lbl-manual-place" label={text('Địa điểm (place_id)', 'Place (canonical place_id)')}>
                              <Select value={labelPlaceId || NONE_SENTINEL} onValueChange={v => setLabelPlaceId(v === NONE_SENTINEL ? '' : v)}>
                                <SelectTrigger id="lbl-manual-place"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value={NONE_SENTINEL}>{text('Chọn địa điểm...', 'Select place...')}</SelectItem>
                                  {catalogPlaces.slice(0, 120).map(p => {
                                    const id = String(p.place_id ?? p.id);
                                    return <SelectItem key={id} value={id}>{String(p.name)}</SelectItem>;
                                  })}
                                </SelectContent>
                              </Select>
                            </FormField>
                            <FormField id="lbl-manual-grade" label={text('Mức phù hợp (0–3)', 'Relevance Grade (0–3)')}>
                              <Select value={labelGrade} onValueChange={setLabelGrade}>
                                <SelectTrigger id="lbl-manual-grade"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="0">{text('0 — Không phù hợp', '0 — Irrelevant')}</SelectItem>
                                  <SelectItem value="1">{text('1 — Tạm được', '1 — Marginal')}</SelectItem>
                                  <SelectItem value="2">{text('2 — Phù hợp', '2 — Relevant')}</SelectItem>
                                  <SelectItem value="3">{text('3 — Rất phù hợp', '3 — Highly relevant')}</SelectItem>
                                </SelectContent>
                              </Select>
                            </FormField>
                            <div>
                              <Button type="submit" variant="secondary" disabled={busy}>
                                {text('Lưu nhãn', 'Save judgment')}
                              </Button>
                            </div>
                          </form>

                          <form onSubmit={e => void handleImportJudgments(e)} className="flex flex-col gap-3">
                            <h4 className="m-0 text-[14px] font-bold">Import CSV / JSONL</h4>
                            <FormField id="lbl-import-fmt" label={text('Định dạng', 'Format')}>
                              <Select value={importFormat} onValueChange={v => setImportFormat(v as 'CSV' | 'JSONL')}>
                                <SelectTrigger id="lbl-import-fmt"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="CSV">CSV</SelectItem>
                                  <SelectItem value="JSONL">JSONL</SelectItem>
                                </SelectContent>
                              </Select>
                            </FormField>
                            <FormField id="lbl-import-content" label={text('Nội dung', 'Content')}>
                              <Textarea
                                id="lbl-import-content"
                                rows={4}
                                value={importContent}
                                onChange={e => setImportContent(e.target.value)}
                                placeholder="q1,g1,<place-uuid>,3,VALIDATION,admin1,HUMAN"
                              />
                            </FormField>
                            <div>
                              <Button type="submit" variant="secondary" disabled={busy}>
                                {text('Import & Kiểm tra Schema', 'Import & Validate Schema')}
                              </Button>
                            </div>
                            {importErrors.length > 0 && (
                              <pre className="m-0 max-h-48 overflow-auto rounded-[10px] border border-[var(--status-error-fg)] bg-[var(--status-error-bg)] p-3 text-[12px] text-[var(--status-error-fg)]">
                                {JSON.stringify(importErrors, null, 2)}
                              </pre>
                            )}
                          </form>
                        </div>
                      </details>
                    )}
                  </CardContent>
                </Card>
              );
            })()}
          </div>
        </TabsContent>

        {/* ── TAB C: EVALUATION & WEIGHT TUNING ── */}
        <TabsContent value="eval">
          <div className="flex flex-col gap-4 pt-2">
            {datasets.filter(d => d.provenance_tier !== 'SYNTHETIC_FIXTURE').length === 0 && (
              <div
                role="status"
                className="rounded-[12px] border border-[var(--status-warning-fg)]/30 bg-[var(--status-warning-bg)] px-4 py-3 text-[13px] text-[var(--status-warning-fg)]"
              >
                <strong>QUALITY_PENDING / NO_DATA:</strong>{' '}
                {text(
                  'Chưa có bộ benchmark người chấm (HUMAN_LABELED) hoặc hành vi thực (REAL_BEHAVIORAL). SYNTHETIC_FIXTURE chỉ xác minh kỹ thuật.',
                  'No HUMAN_LABELED or REAL_BEHAVIORAL dataset yet. SYNTHETIC_FIXTURE runs verify plumbing only.',
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <Card kind="panel" className="ark-card">
                <CardHeader>
                  <CardTitle>{text('Chạy Offline Evaluation', 'Run Offline Evaluation')}</CardTitle>
                </CardHeader>
                <CardContent>
                  <form
                    className="flex flex-col gap-4"
                    onSubmit={e => {
                      e.preventDefault();
                      if (!evalDatasetId) return;
                      void runAction(async () => {
                        await adminRankingApi.startEvaluation(travel, {
                          eval_dataset_id: evalDatasetId,
                          config_version_id: evalConfigId || undefined,
                          baseline_mode: evalBaselineMode,
                          split: evalSplit,
                        });
                        await refreshAll();
                        showToast(text('Đã khởi chạy job Evaluation nền.', 'Queued background evaluation job.'), 'success');
                      });
                    }}
                  >
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <FormField id="eval-ds" label="Dataset">
                        <Select value={evalDatasetId || NONE_SENTINEL} onValueChange={v => setEvalDatasetId(v === NONE_SENTINEL ? '' : v)}>
                          <SelectTrigger id="eval-ds"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value={NONE_SENTINEL}>{text('Chọn dataset...', 'Select dataset...')}</SelectItem>
                            {datasets.map(d => (
                              <SelectItem key={String(d.eval_dataset_id)} value={String(d.eval_dataset_id)}>
                                {`${String(d.name)} [${String(d.provenance_tier)}]`}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </FormField>
                      <FormField id="eval-cfg" label={text('Cấu hình', 'Config')}>
                        <Select value={evalConfigId || NONE_SENTINEL} onValueChange={v => setEvalConfigId(v === NONE_SENTINEL ? '' : v)}>
                          <SelectTrigger id="eval-cfg"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value={NONE_SENTINEL}>{text('Active deployment', 'Active deployment')}</SelectItem>
                            {configs.map(c => (
                              <SelectItem key={String(c.config_version_id)} value={String(c.config_version_id)}>
                                {String(c.version_tag)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </FormField>
                      <FormField id="eval-mode" label="Baseline / Challenger">
                        <Select value={evalBaselineMode} onValueChange={setEvalBaselineMode}>
                          <SelectTrigger id="eval-mode"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="HYBRID_V1">HYBRID_V1</SelectItem>
                            <SelectItem value="BASIC_ONLY">BASIC_ONLY</SelectItem>
                            <SelectItem value="FALLBACK_ONLY">FALLBACK_ONLY</SelectItem>
                            <SelectItem value="CONTENT_CONTEXT">CONTENT_CONTEXT</SelectItem>
                            <SelectItem value="CHALLENGER">CHALLENGER</SelectItem>
                          </SelectContent>
                        </Select>
                      </FormField>
                      <FormField id="eval-split" label="Split">
                        <Select value={evalSplit} onValueChange={setEvalSplit}>
                          <SelectTrigger id="eval-split"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="VALIDATION">VALIDATION</SelectItem>
                            <SelectItem value="TEST">TEST (Holdout)</SelectItem>
                            <SelectItem value="ALL">ALL</SelectItem>
                          </SelectContent>
                        </Select>
                      </FormField>
                    </div>
                    <div>
                      <Button type="submit" variant="primary" disabled={busy || !evalDatasetId}>
                        {text('Chạy Evaluation', 'Run Evaluation')}
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>

              <Card kind="panel" className="ark-card">
                <CardHeader>
                  <CardTitle>{text('Tìm trọng số (Weight Tuning — Validation Split)', 'Weight Tuning (Validation Split Only)')}</CardTitle>
                </CardHeader>
                <CardContent>
                  <form
                    className="flex flex-col gap-4"
                    onSubmit={e => {
                      e.preventDefault();
                      if (!evalDatasetId) return;
                      void runAction(async () => {
                        await adminRankingApi.startTuning(travel, {
                          eval_dataset_id: evalDatasetId,
                          base_config_version_id: evalConfigId || undefined,
                          strategy: tuneStrategy,
                          seed: Number(tuneSeed) || 42,
                          max_trials: Number(tuneTrials) || 12,
                          allow_demo_tuning: tuneAllowDemo,
                        });
                        await refreshAll();
                        showToast(text('Đã khởi chạy Weight Tuning (không auto-activate).', 'Started Weight Tuning job (no auto-activate).'), 'success');
                      });
                    }}
                  >
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <FormField id="tune-strategy" label={text('Chiến lược', 'Strategy')}>
                        <Select value={tuneStrategy} onValueChange={v => setTuneStrategy(v as 'RANDOM' | 'GRID')}>
                          <SelectTrigger id="tune-strategy"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="RANDOM">RANDOM (Seeded)</SelectItem>
                            <SelectItem value="GRID">GRID (Bounded)</SelectItem>
                          </SelectContent>
                        </Select>
                      </FormField>
                      <FormField id="tune-seed" label="Seed">
                        <Input id="tune-seed" type="number" value={tuneSeed} onChange={e => setTuneSeed(e.target.value)} />
                      </FormField>
                      <FormField id="tune-trials" label="Max Trials (1..200)">
                        <Input id="tune-trials" type="number" min={1} max={200} value={tuneTrials} onChange={e => setTuneTrials(e.target.value)} />
                      </FormField>
                    </div>
                    <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-[13px]">
                      <Checkbox checked={tuneAllowDemo} onCheckedChange={v => setTuneAllowDemo(v === true)} />
                      <span>
                        {text(
                          'Cho phép chạy Demo trên SYNTHETIC_FIXTURE (gắn nhãn DEMO)',
                          'Allow Demo tuning on SYNTHETIC_FIXTURE (labeled DEMO)',
                        )}
                      </span>
                    </label>
                    <div>
                      <Button type="submit" variant="secondary" disabled={busy || !evalDatasetId}>
                        {text('Khởi chạy Tuning Job', 'Start Tuning Job')}
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>
            </div>

            <Card kind="panel" className="ark-card">
              <CardHeader>
                <CardTitle>{text(`Lịch sử Evaluation Runs (${evaluations.length})`, `Evaluation Runs (${evaluations.length})`)}</CardTitle>
              </CardHeader>
              <CardContent>
                <DataTable
                  ariaLabel={text('Lịch sử evaluation runs', 'Evaluation runs table')}
                  data={evaluations}
                  columns={evalColumns}
                  getRowId={r => String(r.eval_run_id)}
                  paginationMode="client"
                  initialPageSize={10}
                />
              </CardContent>
            </Card>

            <Card kind="panel" className="ark-card">
              <CardHeader>
                <CardTitle>{text(`Lịch sử Tuning Jobs (${tuningJobs.length})`, `Tuning Jobs (${tuningJobs.length})`)}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <DataTable
                  ariaLabel={text('Lịch sử tuning jobs', 'Tuning jobs table')}
                  data={tuningJobs}
                  columns={tuningColumns}
                  getRowId={r => String(r.tuning_job_id)}
                  paginationMode="client"
                  initialPageSize={10}
                />
                {selectedTrials.length > 0 && (
                  <DataTable
                    ariaLabel={text('Chi tiết tuning trials', 'Tuning trials table')}
                    data={selectedTrials}
                    columns={trialColumns}
                    getRowId={r => String(r.trial_id)}
                    paginationMode="client"
                    initialPageSize={10}
                  />
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* ── TAB D: CONFIG, CF & DEPLOYMENT REGISTRY ── */}
        <TabsContent value="registry">
          <div className="flex flex-col gap-4 pt-2">
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <Card kind="panel" className="ark-card">
                <CardHeader>
                  <CardTitle>{text('Tạo Ranking Config Version (DRAFT)', 'Create Ranking Config Version (DRAFT)')}</CardTitle>
                </CardHeader>
                <CardContent>
                  <form onSubmit={e => void handleCreateConfig(e)} className="flex flex-col gap-4">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <FormField id="cfg-name" label={text('Tên cấu hình', 'Config name')}>
                        <Input id="cfg-name" value={cfgName} onChange={e => setCfgName(e.target.value)} required placeholder="Hybrid Challenger v2" />
                      </FormField>
                      <FormField id="cfg-tag" label="Version tag">
                        <Input id="cfg-tag" value={cfgTag} onChange={e => setCfgTag(e.target.value)} placeholder="hybrid-v2-cand" />
                      </FormField>
                      <FormField id="cfg-wb" label="Weight Basic (B)">
                        <Input id="cfg-wb" type="number" step="0.01" min="0" value={wBasic} onChange={e => setWBasic(e.target.value)} />
                      </FormField>
                      <FormField id="cfg-wc" label="Weight Content (C)">
                        <Input id="cfg-wc" type="number" step="0.01" min="0" value={wContent} onChange={e => setWContent(e.target.value)} />
                      </FormField>
                      <FormField id="cfg-wf" label="Weight CF (F)">
                        <Input id="cfg-wf" type="number" step="0.01" min="0" value={wCf} onChange={e => setWCf(e.target.value)} />
                      </FormField>
                      <FormField id="cfg-wx" label="Weight Context (X)">
                        <Input id="cfg-wx" type="number" step="0.01" min="0" value={wContext} onChange={e => setWContext(e.target.value)} />
                      </FormField>
                    </div>
                    <div>
                      <Button type="submit" variant="primary" disabled={busy}>
                        {text('Tạo Config DRAFT', 'Create DRAFT Config')}
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>

              <Card kind="panel" className="ark-card">
                <CardHeader>
                  <CardTitle>Item-based Collaborative Filtering Builder</CardTitle>
                  <p className="m-0 text-[13px] text-[var(--color-text-secondary)]">
                    {text(
                      'Build ma trận tương đồng cosine có shrinkage (lambda=10, topK=100). Khi thiếu dữ liệu, CF tự giữ chế độ unavailable.',
                      'Build cosine similarity matrix with shrinkage (lambda=10, topK=100). Stays unavailable when data is insufficient.',
                    )}
                  </p>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busy}
                      onClick={() =>
                        void runAction(async () => {
                          await adminRankingApi.enqueueCfBuild(travel, { lambda: 10.0, top_k: 100 });
                          await refreshAll();
                          showToast(text('Đã đưa CF Build Job vào hàng đợi nền.', 'Queued CF Build Job.'), 'success');
                        })
                      }
                    >
                      {text('Chạy CF Build Job', 'Run CF Build Job')}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        void runAction(async () => {
                          await adminRankingApi.recomputeCohorts(travel, 30, 5);
                          await refreshAll();
                          showToast(text('Đã tính lại Cohort snapshot.', 'Recomputed cohort snapshot.'), 'success');
                        })
                      }
                    >
                      {text(`Tính lại Cohort Snapshot (${cohorts.length})`, `Recompute Cohorts (${cohorts.length})`)}
                    </Button>
                  </div>
                  {cfJobs.length > 0 && (
                    <DataTable
                      ariaLabel="CF Build Jobs"
                      data={cfJobs.slice(0, 5)}
                      columns={cfJobColumns}
                      getRowId={r => String(r.job_id)}
                      paginationMode="none"
                    />
                  )}
                  {cfArtifacts.length > 0 && (
                    <DataTable
                      ariaLabel="CF Artifacts"
                      data={cfArtifacts.slice(0, 5)}
                      columns={cfArtifactColumns}
                      getRowId={r => String(r.artifact_id)}
                      paginationMode="none"
                    />
                  )}
                </CardContent>
              </Card>
            </div>

            <Card kind="panel" className="ark-card">
              <CardHeader>
                <CardTitle>{text(`Ranking Config Versions (${configs.length})`, `Ranking Config Versions (${configs.length})`)}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <FormField id="reg-reason" label={text('Lý do Activate / Rollback (Audit Log)', 'Activate / Rollback Reason (Audit Log)')}>
                    <Input
                      id="reg-reason"
                      value={activateReason}
                      onChange={e => setActivateReason(e.target.value)}
                      placeholder={text('vd: Activate sau khi kiểm tra validation', 'e.g. Activate after validation check')}
                    />
                  </FormField>
                  <FormField id="reg-eval-run" label={text('Evaluation Run khi Validate (tùy chọn)', 'Evaluation Run for Validate (optional)')}>
                    <Select value={validateEvalRunId || NONE_SENTINEL} onValueChange={v => setValidateEvalRunId(v === NONE_SENTINEL ? '' : v)}>
                      <SelectTrigger id="reg-eval-run"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE_SENTINEL}>
                          {text('Không gắn evaluation run (giữ QUALITY_PENDING)', 'None (keep QUALITY_PENDING)')}
                        </SelectItem>
                        {evaluations
                          .filter(ev => ev.status === 'SUCCEEDED')
                          .map(ev => (
                            <SelectItem key={String(ev.eval_run_id)} value={String(ev.eval_run_id)}>
                              {`${String(ev.dataset_name)} · ${String(ev.baseline_mode)} / ${String(ev.split)} · ${String(ev.eval_run_id).slice(0, 8)}`}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </FormField>
                  <FormField id="reg-reviewer-note" label={text('Ghi chú người duyệt (xét PASSED)', 'Reviewer note (for PASSED)')}>
                    <Input
                      id="reg-reviewer-note"
                      value={validateReviewerNote}
                      onChange={e => setValidateReviewerNote(e.target.value)}
                      placeholder={text('vd: Đã rà kết quả TEST so sánh baseline', 'e.g. Reviewed TEST vs baseline')}
                    />
                  </FormField>
                  <label className="flex min-h-11 cursor-pointer items-center gap-2.5 self-end pb-1 text-[13px]">
                    <Checkbox checked={activateAllowDemo} onCheckedChange={v => setActivateAllowDemo(v === true)} />
                    <span>{text('Cho phép Activate DEMO', 'Allow DEMO Activation')}</span>
                  </label>
                </div>

                <DataTable
                  ariaLabel={text('Danh sách phiên bản cấu hình ranking', 'Ranking config versions table')}
                  data={configs}
                  columns={configColumns}
                  getRowId={r => String(r.config_version_id)}
                  paginationMode="client"
                  initialPageSize={10}
                />
              </CardContent>
            </Card>

            <Card kind="panel" className="ark-card">
              <CardHeader>
                <CardTitle>{text(`Lịch sử Deployment & Rollback (${deployments.length})`, `Deployment & Rollback History (${deployments.length})`)}</CardTitle>
              </CardHeader>
              <CardContent>
                <DataTable
                  ariaLabel={text('Lịch sử deployment ranking', 'Deployment history table')}
                  data={deployments}
                  columns={deploymentColumns}
                  getRowId={r => String(r.deployment_id)}
                  paginationMode="client"
                  initialPageSize={10}
                />
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* ── TAB E: OPERATIONAL ANALYTICS ── */}
        <TabsContent value="analytics">
          <div className="flex flex-col gap-4 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-[13px] text-[var(--color-text-secondary)]">
                {text(
                  'Chỉ tính traffic người dùng thực (loại bỏ toàn bộ Admin Playground).',
                  'Counts real user traffic only (Admin Playground excluded).',
                )}
              </span>
              <Select value={String(analyticsHours)} onValueChange={v => setAnalyticsHours(Number(v))}>
                <SelectTrigger aria-label={text('Khoảng thời gian thống kê', 'Analytics window')} className="h-10 min-h-10 w-[160px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="24">{text('24 giờ qua', 'Last 24 hours')}</SelectItem>
                  <SelectItem value="168">{text('7 ngày qua', 'Last 7 days')}</SelectItem>
                  <SelectItem value="720">{text('30 ngày qua', 'Last 30 days')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {analytics && (() => {
              const req = (analytics.requests ?? {}) as Resource;
              const avail = (analytics.scorer_availability ?? {}) as Resource;
              const effW = (analytics.effective_weights_avg ?? {}) as Resource;
              const fresh = (analytics.freshness ?? {}) as Resource;
              const cov = (analytics.coverage_and_exposure ?? {}) as Resource;
              const eng = (analytics.online_engagement ?? {}) as Resource;
              return (
                <>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <Card kind="panel" className="ark-kpi flex flex-col gap-1 p-5">
                      <span className="text-[12px] font-medium text-[var(--color-text-secondary)]">
                        {text('Tổng Requests', 'Total Requests')}
                      </span>
                      <strong className="text-[26px] leading-[32px] font-bold text-[var(--color-heading)] tabular-nums">
                        {String(req.total ?? 0)}
                      </strong>
                      <span className="text-[12px] text-[var(--color-text-secondary)] tabular-nums">
                        Avg candidates: {String(req.avg_candidates ?? 0)}
                      </span>
                    </Card>

                    <Card kind="panel" className="ark-kpi flex flex-col gap-1 p-5">
                      <span className="text-[12px] font-medium text-[var(--color-text-secondary)]">
                        Latency p50 / p95 / p99
                      </span>
                      <strong className="text-[26px] leading-[32px] font-bold text-[var(--color-heading)] tabular-nums">
                        {String(req.latency_ms_p95 ?? 0)} ms
                      </strong>
                      <span className="text-[12px] text-[var(--color-text-secondary)] tabular-nums">
                        p50={String(req.latency_ms_p50 ?? 0)} · p99={String(req.latency_ms_p99 ?? 0)} ms
                      </span>
                    </Card>

                    <Card kind="panel" className="ark-kpi flex flex-col gap-1 p-5">
                      <span className="text-[12px] font-medium text-[var(--color-text-secondary)]">
                        Empty / Fallback / Degraded
                      </span>
                      <strong className="text-[26px] leading-[32px] font-bold text-[var(--color-heading)] tabular-nums">
                        {fmtPct(req.fallback_rate)}
                      </strong>
                      <span className="text-[12px] text-[var(--color-text-secondary)] tabular-nums">
                        Empty: {fmtPct(req.empty_rate)} · Degraded: {fmtPct(req.degraded_rate)}
                      </span>
                    </Card>

                    <Card kind="panel" className="ark-kpi flex flex-col gap-1 p-5">
                      <span className="text-[12px] font-medium text-[var(--color-text-secondary)]">
                        Verified Impressions / CTR
                      </span>
                      <strong className="text-[26px] leading-[32px] font-bold text-[var(--color-heading)] tabular-nums">
                        {eng.ctr == null ? 'NO_DATA' : fmtPct(eng.ctr)}
                      </strong>
                      <span className="text-[12px] text-[var(--color-text-secondary)] tabular-nums">
                        Impr: {String(eng.impressions_verified ?? 0)} · Clicks: {String(eng.clicks ?? 0)} · Trip: {String(eng.add_to_trip_confirmed_server ?? 0)}
                      </span>
                    </Card>
                  </div>

                  <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                    <Card kind="panel" className="ark-card">
                      <CardHeader>
                        <CardTitle>Scorer Availability &amp; Effective Weights</CardTitle>
                      </CardHeader>
                      <CardContent>
                        <div className="overflow-x-auto rounded-[12px] border border-[var(--color-border)]">
                          <table className="w-full border-collapse text-[14px]">
                            <thead className="bg-[var(--color-surface-subtle)]">
                              <tr className="border-b border-[var(--color-border)] text-left text-[13px] font-semibold text-[var(--color-text-secondary)]">
                                <th className="px-3 py-2.5">Scorer</th>
                                <th className="px-3 py-2.5 text-right tabular-nums">Availability</th>
                                <th className="px-3 py-2.5 text-right tabular-nums">Avg Effective Weight</th>
                              </tr>
                            </thead>
                            <tbody>
                              {[
                                ['Basic (B)', avail.basic, effW.basic],
                                ['Content (C)', avail.content, effW.content],
                                ['Collaborative (F)', avail.collaborative, effW.collaborative],
                                ['Context (X)', avail.context, effW.context],
                              ].map(([label, av, ew]) => (
                                <tr key={String(label)} className="border-b border-[var(--color-border)] last:border-b-0">
                                  <td className="px-3 py-2.5 font-medium">{String(label)}</td>
                                  <td className="px-3 py-2.5 text-right tabular-nums">{fmtPct(av)}</td>
                                  <td className="px-3 py-2.5 text-right tabular-nums">{fmt(ew, 3)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </CardContent>
                    </Card>

                    <Card kind="panel" className="ark-card">
                      <CardHeader>
                        <CardTitle>Freshness, Coverage &amp; New-Item Exposure</CardTitle>
                      </CardHeader>
                      <CardContent className="flex flex-col gap-3">
                        <div className="overflow-x-auto rounded-[12px] border border-[var(--color-border)]">
                          <table className="w-full border-collapse text-[14px]">
                            <tbody>
                              <tr className="border-b border-[var(--color-border)]">
                                <td className="px-3 py-2.5 text-[var(--color-text-secondary)]">Projection Freshness</td>
                                <td className="px-3 py-2.5 text-right tabular-nums">
                                  {String(fresh.projection_as_of ?? '—')} ({String(fresh.projection_age_seconds ?? -1)}s)
                                </td>
                              </tr>
                              <tr className="border-b border-[var(--color-border)]">
                                <td className="px-3 py-2.5 text-[var(--color-text-secondary)]">Cohort Snapshot</td>
                                <td className="px-3 py-2.5 text-right"><code>{String(fresh.cohort_snapshot_version ?? '—')}</code></td>
                              </tr>
                              <tr className="border-b border-[var(--color-border)]">
                                <td className="px-3 py-2.5 text-[var(--color-text-secondary)]">CF Artifact</td>
                                <td className="px-3 py-2.5 text-right"><code>{String(fresh.cf_artifact_version ?? 'NONE')}</code></td>
                              </tr>
                              <tr className="border-b border-[var(--color-border)]">
                                <td className="px-3 py-2.5 text-[var(--color-text-secondary)]">Catalog Coverage</td>
                                <td className="px-3 py-2.5 text-right tabular-nums">
                                  {fmtPct(cov.catalog_coverage)} ({String(cov.unique_places_recommended ?? 0)} / {String(cov.published_places ?? 0)})
                                </td>
                              </tr>
                              <tr className="border-b border-[var(--color-border)]">
                                <td className="px-3 py-2.5 text-[var(--color-text-secondary)]">Unrated / New Items Exposed</td>
                                <td className="px-3 py-2.5 text-right tabular-nums">{String(cov.unrated_new_items_exposed ?? 0)}</td>
                              </tr>
                              <tr>
                                <td className="px-3 py-2.5 text-[var(--color-text-secondary)]">Accepts / Skips</td>
                                <td className="px-3 py-2.5 text-right tabular-nums">{String(eng.accepts ?? 0)} / {String(eng.skips ?? 0)}</td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                        {Boolean(eng.attribution_definition) && (
                          <span className="text-[12px] text-[var(--color-text-secondary)]">
                            {String(eng.attribution_definition)}
                          </span>
                        )}
                      </CardContent>
                    </Card>
                  </div>
                </>
              );
            })()}
          </div>
        </TabsContent>
      </Tabs>

      {/* Activate Config ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(activateTarget)}
        onOpenChange={open => { if (!open) setActivateTarget(null); }}
        title={text(
          `Kích hoạt cấu hình ${String(activateTarget?.version_tag ?? '')}?`,
          `Activate config ${String(activateTarget?.version_tag ?? '')}?`,
        )}
        description={text(
          `Thao tác này sẽ cập nhật active deployment (lý do: "${activateReason.trim()}").`,
          `This will update the active deployment (reason: "${activateReason.trim()}").`,
        )}
        confirmLabel={text('Xác nhận Activate', 'Confirm Activate')}
        cancelLabel={text('Hủy', 'Cancel')}
        loading={busy}
        onConfirm={() => {
          if (!activateTarget) return;
          const target = activateTarget;
          const reason = activateReason.trim();
          setActivateTarget(null);
          void runAction(async () => {
            await adminRankingApi.activateDeployment(travel, {
              config_version_id: String(target.config_version_id),
              reason,
              allow_demo_activation: activateAllowDemo,
            });
            await refreshAll();
            showToast(text('Đã kích hoạt cấu hình mới (transaction-safe).', 'Activated new config (transaction-safe).'), 'success');
          });
        }}
      />

      {/* Rollback Deployment ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(rollbackTarget)}
        onOpenChange={open => { if (!open) setRollbackTarget(null); }}
        title={text(
          `Rollback về deployment ${String(rollbackTarget?.deployment_id ?? '').slice(0, 8)}?`,
          `Rollback to deployment ${String(rollbackTarget?.deployment_id ?? '').slice(0, 8)}?`,
        )}
        description={text(
          `Cấu hình: ${String(rollbackTarget?.config_version_tag ?? '')}`,
          `Configuration: ${String(rollbackTarget?.config_version_tag ?? '')}`,
        )}
        confirmLabel={text('Xác nhận Rollback', 'Confirm Rollback')}
        cancelLabel={text('Hủy', 'Cancel')}
        destructive
        loading={busy}
        onConfirm={() => {
          if (!rollbackTarget) return;
          const target = rollbackTarget;
          const reason = activateReason.trim() || 'Rollback from Admin Registry';
          setRollbackTarget(null);
          void runAction(async () => {
            await adminRankingApi.rollbackDeployment(travel, String(target.deployment_id), reason);
            await refreshAll();
            showToast(text('Đã rollback deployment thành công.', 'Deployment rolled back.'), 'success');
          });
        }}
      />
    </section>
  );
}
