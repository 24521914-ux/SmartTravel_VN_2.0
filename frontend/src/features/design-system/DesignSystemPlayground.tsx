import { useState } from 'react';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { useToast } from '../../app/providers/ToastProvider';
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
  Skeleton,
  Textarea,
} from '../../shared/ui';
import { Avatar, AvatarFallback } from '../../shared/ui/Avatar';
import { DatePicker } from '../../shared/ui/DatePicker';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../shared/ui/Dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../shared/ui/DropdownMenu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../shared/ui/Select';
import { Separator } from '../../shared/ui/Separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '../../shared/ui/Sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../shared/ui/Tabs';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../../shared/ui/Tooltip';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '../../shared/ui/Accordion';
import { Checkbox } from '../../shared/ui/Checkbox';
import { Pagination } from '../../shared/ui/Pagination';
import { Popover, PopoverContent, PopoverTrigger } from '../../shared/ui/Popover';
import { RadioGroup, RadioGroupItem } from '../../shared/ui/RadioGroup';
import { Slider } from '../../shared/ui/Slider';
import { Switch } from '../../shared/ui/Switch';
import { FileUpload } from '../../shared/ui/FileUpload';
import { FacebookLogo, GoogleLogo } from '../../shared/ui/BrandLogos';
import { DataTable, type DataTableColumnMeta } from '../../shared/patterns/DataTable';
import { ReasonRejectDialog } from '../../shared/patterns/ReasonRejectDialog';
import { ConfirmDialog, EmptyState, ErrorState, PageHeader, StatusBadge } from '../../shared/patterns';
import { FilterSheet } from '../../shared/patterns/FilterSheet';

export function DesignSystemPlayground() {
  const { theme, locale, toggleTheme, toggleLocale, text } = useAppPreferences();
  const { showToast } = useToast();
  const [date, setDate] = useState('2027-01-08');
  const [selectVal, setSelectVal] = useState('da-nang');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [checkedSample, setCheckedSample] = useState(true);
  const [radioVal, setRadioVal] = useState('PER_PERSON');
  const [priceRange, setPriceRange] = useState<number[]>([100000, 800000]);
  const [pageNum, setPageNum] = useState(2);
  const [filterOpen, setFilterOpen] = useState(false);
  const [switchSample, setSwitchSample] = useState(true);
  const [sampleFiles, setSampleFiles] = useState<File[]>([]);
  const [rejectOpen, setRejectOpen] = useState(false);

  const sampleRows = [
    { id: 'row-1', name: 'Bãi biển Mỹ Khê', score: 94, status: 'PUBLISHED' },
    { id: 'row-2', name: 'Phố cổ Hội An', score: 91, status: 'PENDING_APPROVAL' },
    { id: 'row-3', name: 'Đồi chè Cầu Đất', score: 78, status: 'REJECTED' },
  ];

  return (
    <TooltipProvider>
      <div
        data-ui-v2
        data-testid="ds-playground"
        className="min-h-screen bg-[var(--color-background)] text-[var(--color-text-primary)] px-4 py-8 md:px-6"
      >
        <div className="mx-auto flex max-w-[1240px] flex-col gap-8">
          <PageHeader
            eyebrow="SmartTravel VN · v1.0"
            title={text('Trang mẫu Design System', 'Design System Playground')}
            description={text(
              'Kiểm tra token màu, hiệu ứng nhấn press-glass, chuyển động vào/ra và tương phản WCAG 2.2 AA ở cả Light/Dark và VI/EN.',
              'Inspect color tokens, press-glass interaction, enter/exit animations, and WCAG 2.2 AA contrast in Light/Dark and VI/EN.',
            )}
            action={
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" icon={theme === 'dark' ? 'sun' : 'moon'} onClick={toggleTheme} data-testid="ds-toggle-theme">
                  {theme === 'dark' ? 'Light' : 'Dark'}
                </Button>
                <Button variant="outline" size="sm" icon="globe" onClick={toggleLocale} data-testid="ds-toggle-locale">
                  {locale === 'vi' ? 'EN' : 'VI'}
                </Button>
              </div>
            }
          />

          <Card kind="panel">
            <CardHeader>
              <CardTitle>{text('Nút & hiệu ứng nhấn press-glass', 'Buttons & press-glass')}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-4 p-1.5">
                <Button variant="primary" size="md" icon="plus" data-testid="ds-btn-primary">
                  {text('Tạo chuyến đi', 'Create trip')}
                </Button>
                <Button variant="secondary" size="md" data-testid="ds-btn-secondary">
                  {text('Lưu yêu thích', 'Save favorite')}
                </Button>
                <Button variant="outline" size="md" data-testid="ds-btn-outline">
                  {text('Đặt lại', 'Reset')}
                </Button>
                <Button variant="subtle" size="md" data-testid="ds-btn-subtle">
                  {text('Xem thêm', 'More')}
                </Button>
                <Button variant="danger" size="md" icon="trash" data-testid="ds-btn-danger">
                  {text('Xóa chuyến đi', 'Delete trip')}
                </Button>
                <Button variant="link" size="md" data-testid="ds-btn-link">
                  {text('Xem chi tiết', 'View details')}
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-4 p-1.5">
                <Button variant="primary" size="sm">{text('Cỡ SM', 'Size SM')}</Button>
                <Button variant="primary" size="md">{text('Cỡ MD', 'Size MD')}</Button>
                <Button variant="primary" size="lg">{text('Cỡ LG', 'Size LG')}</Button>
                <Button variant="outline" size="icon" icon="bell" aria-label={text('Thông báo', 'Notifications')} />
                <Button variant="primary" loading>{text('Đang lưu', 'Saving')}</Button>
                <Button variant="primary" disabled data-testid="ds-btn-disabled">{text('Vô hiệu hóa', 'Disabled')}</Button>
              </div>
            </CardContent>
          </Card>

          <Card kind="panel">
            <CardHeader>
              <CardTitle>{text('Nhãn trạng thái (Badge & StatusBadge)', 'Badges & StatusBadge')}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-3">
              <Badge variant="neutral">Neutral</Badge>
              <Badge variant="info">Info</Badge>
              <Badge variant="success">Success</Badge>
              <Badge variant="warning">Warning</Badge>
              <Badge variant="danger">Danger</Badge>
              <Separator orientation="vertical" className="h-5" />
              <StatusBadge status="APPROVED" />
              <StatusBadge status="PENDING" />
              <StatusBadge status="REJECTED" />
              <StatusBadge status="DRAFT" />
            </CardContent>
          </Card>

          <Card kind="panel">
            <CardHeader>
              <CardTitle>{text('Biểu mẫu (Input, Textarea, Select, DatePicker)', 'Forms')}</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <FormField id="ds-name" label={text('Tên chuyến đi', 'Trip name')} required helperText={text('Tối đa 120 ký tự', 'Max 120 characters')}>
                <Input id="ds-name" placeholder={text('Đà Nẵng cuối tuần', 'Weekend in Da Nang')} />
              </FormField>
              <FormField id="ds-budget" label={text('Ngân sách', 'Budget')} unit="VND" error={text('Vui lòng nhập số lớn hơn 0.', 'Please enter a number above 0.')}>
                <Input id="ds-budget" type="number" defaultValue="-1" aria-invalid="true" aria-describedby="ds-budget-error" />
              </FormField>
              <FormField id="ds-dest" label={text('Điểm đến', 'Destination')}>
                <Select value={selectVal} onValueChange={setSelectVal}>
                  <SelectTrigger id="ds-dest" data-testid="ds-select-trigger">
                    <SelectValue placeholder={text('Chọn tỉnh/thành', 'Choose province')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="da-nang">Đà Nẵng</SelectItem>
                    <SelectItem value="ha-noi">Hà Nội</SelectItem>
                    <SelectItem value="hue">Huế</SelectItem>
                    <SelectItem value="da-lat">Đà Lạt</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
              <FormField id="ds-date" label={text('Ngày khởi hành', 'Start date')}>
                <DatePicker id="ds-date" value={date} onChange={setDate} locale={locale} />
              </FormField>
              <FormField id="ds-note" label={text('Ghi chú', 'Notes')} className="md:col-span-2">
                <Textarea id="ds-note" placeholder={text('Ghi chú lịch trình...', 'Itinerary notes...')} />
              </FormField>
            </CardContent>
          </Card>

          <Card kind="panel">
            <CardHeader>
              <CardTitle>{text('Overlay, Tabs, Menu & Tooltip', 'Overlays, Tabs, Menu & Tooltip')}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <div className="flex flex-wrap items-center gap-3 p-1.5">
                <Dialog>
                  <DialogTrigger asChild>
                    <Button variant="outline" data-testid="ds-open-dialog">{text('Mở Dialog', 'Open Dialog')}</Button>
                  </DialogTrigger>
                  <DialogContent closeLabel={text('Đóng hộp thoại', 'Close dialog')}>
                    <DialogHeader>
                      <DialogTitle>{text('Tạo bộ sưu tập mới', 'Create new collection')}</DialogTitle>
                      <DialogDescription>{text('Kiểm tra chuyển động mở 240ms và đóng 180ms.', 'Verify 240ms enter and 180ms exit animations.')}</DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                      <Button variant="primary">{text('Lưu lại', 'Save')}</Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>

                <Button variant="danger" data-testid="ds-open-confirm" onClick={() => setConfirmOpen(true)}>
                  {text('Thử ConfirmDialog', 'Open ConfirmDialog')}
                </Button>
                <ConfirmDialog
                  open={confirmOpen}
                  onOpenChange={setConfirmOpen}
                  destructive
                  title={text('Xóa chuyến đi này?', 'Delete this trip?')}
                  description={text('Focus mặc định phải đặt vào nút Hủy, không đặt vào nút Xóa.', 'Default focus must land on Cancel, never on Delete.')}
                  confirmLabel={text('Xóa vĩnh viễn', 'Delete permanently')}
                  onConfirm={() => {
                    setConfirmOpen(false);
                    showToast(text('Đã xác nhận trong trang mẫu.', 'Confirmed in playground.'), 'success');
                  }}
                />

                <Sheet>
                  <SheetTrigger asChild>
                    <Button variant="outline" data-testid="ds-open-sheet">{text('Mở Sheet phải', 'Open right Sheet')}</Button>
                  </SheetTrigger>
                  <SheetContent side="right" closeLabel={text('Đóng ngăn', 'Close sheet')}>
                    <SheetHeader>
                      <SheetTitle>{text('Chi tiết điểm dừng', 'Stop details')}</SheetTitle>
                      <SheetDescription>{text('Trượt từ cạnh phải 240ms / 180ms.', 'Slides from right edge 240ms / 180ms.')}</SheetDescription>
                    </SheetHeader>
                    <p className="m-0 text-[14px] leading-[20px] text-[var(--color-text-secondary)]">
                      {text('Nội dung ngăn trượt mẫu.', 'Sample drawer content.')}
                    </p>
                  </SheetContent>
                </Sheet>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" icon="user" data-testid="ds-open-menu">{text('Menu tài khoản', 'Account menu')}</Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuLabel>{text('Nguyễn Du Khách', 'Traveler')}</DropdownMenuLabel>
                    <DropdownMenuItem onSelect={() => showToast('Profile', 'info')}>
                      <Icon name="user" size={16} /> {text('Tài khoản', 'Account')}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem destructive onSelect={() => showToast('Signed out', 'warning')}>
                      <Icon name="signOut" size={16} /> {text('Đăng xuất', 'Sign out')}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="subtle" size="icon" icon="info" aria-label={text('Gợi ý', 'Hint')} />
                  </TooltipTrigger>
                  <TooltipContent>{text('Tooltip xuất hiện sau 300ms.', 'Tooltip appears after 300ms.')}</TooltipContent>
                </Tooltip>

                <Button variant="secondary" onClick={() => showToast(text('Đã lưu thay đổi mẫu.', 'Sample changes saved.'), 'success')}>
                  {text('Toast Thành công', 'Success Toast')}
                </Button>
                <Button variant="outline" onClick={() => showToast(text('Không kết nối được máy chủ.', 'Server unavailable.'), 'error')}>
                  {text('Toast Lỗi', 'Error Toast')}
                </Button>
              </div>

              <Tabs defaultValue="itinerary">
                <TabsList>
                  <TabsTrigger value="itinerary">{text('Lịch trình', 'Itinerary')}</TabsTrigger>
                  <TabsTrigger value="overview">{text('Tổng quan', 'Overview')}</TabsTrigger>
                </TabsList>
                <TabsContent value="itinerary">
                  <div className="flex items-center gap-3 pt-2">
                    <Avatar><AvatarFallback>ST</AvatarFallback></Avatar>
                    <Skeleton className="h-5 w-48" />
                  </div>
                </TabsContent>
                <TabsContent value="overview">
                  <p className="m-0 pt-2 text-[14px] leading-[20px] text-[var(--color-text-secondary)]">
                    {text('Tab tổng quan mẫu.', 'Sample overview tab.')}
                  </p>
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>

          <Card kind="panel">
            <CardHeader>
              <CardTitle>{text('Thành phần Đợt 4 (Khám phá & Gợi ý)', 'Dot 4 Controls (Discovery & Recommendations)')}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <div className="flex flex-wrap items-center gap-6">
                <label className="flex cursor-pointer items-center gap-2 text-[14px]">
                  <Checkbox checked={checkedSample} onCheckedChange={v => setCheckedSample(v === true)} />
                  <span>{text('Chỉ hiện điểm miễn phí', 'Free places only')}</span>
                </label>

                <RadioGroup value={radioVal} onValueChange={setRadioVal} className="flex flex-wrap items-center gap-4">
                  <label className="flex cursor-pointer items-center gap-2 text-[14px]">
                    <RadioGroupItem value="PER_PERSON" />
                    <span>{text('Theo người', 'Per person')}</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-[14px]">
                    <RadioGroupItem value="PER_VISIT" />
                    <span>{text('Theo lượt', 'Per visit')}</span>
                  </label>
                </RadioGroup>

                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" size="sm">{text('Mở Popover', 'Open Popover')}</Button>
                  </PopoverTrigger>
                  <PopoverContent>
                    <p className="m-0 text-[14px] text-[var(--color-text-secondary)]">
                      {text('Nội dung Popover chuẩn v1.0 (150ms vào/ra).', 'Standard v1.0 Popover content (150ms enter/exit).')}
                    </p>
                  </PopoverContent>
                </Popover>

                <Button variant="outline" size="sm" icon="filter" onClick={() => setFilterOpen(true)}>
                  {text('Mở FilterSheet', 'Open FilterSheet')}
                </Button>
                <FilterSheet
                  open={filterOpen}
                  onOpenChange={setFilterOpen}
                  title={text('Bộ lọc mẫu', 'Sample filters')}
                  appliedCount={2}
                  resultCount={18}
                  onReset={() => setPriceRange([0, 2000000])}
                >
                  <p className="m-0 text-[14px] text-[var(--color-text-secondary)]">
                    {text('Ngăn lọc chi tiết chuẩn dùng cho trang Gợi ý.', 'Reusable filter sheet for recommendations.')}
                  </p>
                </FilterSheet>
              </div>

              <div className="max-w-md">
                <p className="mb-1 text-[13px] text-[var(--color-text-secondary)] tabular-nums">
                  {priceRange[0].toLocaleString('vi-VN')} ₫ – {priceRange[1].toLocaleString('vi-VN')} ₫
                </p>
                <Slider
                  min={0}
                  max={2000000}
                  step={50000}
                  value={priceRange}
                  onValueChange={setPriceRange}
                  thumbLabels={[text('Giá tối thiểu', 'Min price'), text('Giá tối đa', 'Max price')]}
                />
              </div>

              <Accordion type="single" collapsible className="rounded-[12px] border border-[var(--color-border)] px-2">
                <AccordionItem value="item-1">
                  <AccordionTrigger>{text('Câu hỏi mẫu 1', 'Sample question 1')}</AccordionTrigger>
                  <AccordionContent>{text('Mở/đóng mượt 240ms / 180ms.', 'Smooth 240ms / 180ms accordion.')}</AccordionContent>
                </AccordionItem>
              </Accordion>

              <Pagination currentPage={pageNum} totalPages={9} onPageChange={setPageNum} />
            </CardContent>
          </Card>

          <Card kind="panel">
            <CardHeader>
              <CardTitle>{text('Thành phần Đợt 5 (Tài khoản & Biểu mẫu)', 'Dot 5 Controls (Account & Forms)')}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <div className="flex flex-wrap items-center gap-6">
                <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[14px]">
                  <Switch checked={switchSample} onCheckedChange={setSwitchSample} />
                  <span>{text('Cá nhân hóa gợi ý', 'Personalized recommendations')}</span>
                </label>

                <div className="flex items-center gap-3">
                  <Button variant="outline" size="sm">
                    <GoogleLogo size={16} />
                    <span>Google</span>
                  </Button>
                  <Button variant="outline" size="sm">
                    <FacebookLogo size={16} />
                    <span>Facebook</span>
                  </Button>
                </div>
              </div>

              <FileUpload
                id="ds-sample-upload"
                accept=".pdf,.jpg,.jpeg,.png"
                files={sampleFiles}
                onFilesChange={setSampleFiles}
                buttonLabel={text('Chọn tệp', 'Choose file')}
                changeLabel={text('Đổi tệp', 'Change file')}
                removeLabel={text('Xóa', 'Remove')}
                emptyLabel={text('Chọn tệp PDF, JPG hoặc PNG (tối đa 10MB)', 'Choose PDF, JPG, or PNG file (max 10MB)')}
              />
            </CardContent>
          </Card>

          <Card kind="panel">
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle>{text('Bảng dữ liệu Đợt 6 (DataTable)', 'Dot 6 DataTable')}</CardTitle>
              <Button variant="outline" size="sm" onClick={() => setRejectOpen(true)}>
                {text('Mở ReasonRejectDialog', 'Open ReasonRejectDialog')}
              </Button>
            </CardHeader>
            <CardContent>
              <DataTable
                testId="ds-datatable"
                ariaLabel={text('Bảng dữ liệu mẫu', 'Sample data table')}
                data={sampleRows}
                getRowId={r => r.id}
                enableRowSelection
                paginationMode="client"
                initialPageSize={10}
                columns={[
                  {
                    accessorKey: 'name',
                    header: text('Địa điểm', 'Place'),
                    cell: ({ row }) => <span className="font-semibold">{row.original.name}</span>,
                  },
                  {
                    accessorKey: 'score',
                    header: text('Điểm', 'Score'),
                    meta: { align: 'right', numeric: true } satisfies DataTableColumnMeta,
                    cell: ({ row }) => row.original.score,
                  },
                  {
                    accessorKey: 'status',
                    header: text('Trạng thái', 'Status'),
                    cell: ({ row }) => <StatusBadge status={row.original.status} />,
                  },
                  {
                    id: 'actions',
                    header: text('Thao tác', 'Actions'),
                    enableSorting: false,
                    meta: { align: 'right', stickyRight: true } satisfies DataTableColumnMeta,
                    cell: () => (
                      <Button variant="outline" size="sm" onClick={() => setRejectOpen(true)}>
                        {text('Từ chối', 'Reject')}
                      </Button>
                    ),
                  },
                ]}
              />
              <ReasonRejectDialog
                open={rejectOpen}
                onOpenChange={setRejectOpen}
                title={text('Từ chối hồ sơ mẫu', 'Reject sample item')}
                description={text('Nhập lý do từ chối bắt buộc trước khi xác nhận.', 'Enter a required rejection reason before confirming.')}
                onConfirm={reason => {
                  setRejectOpen(false);
                  showToast(`${text('Đã từ chối:', 'Rejected:')} ${reason}`, 'warning');
                }}
              />
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <EmptyState
              title={text('Chưa có chuyến đi nào', 'No trips yet')}
              description={text('Bắt đầu tạo hành trình đầu tiên của bạn.', 'Start planning your first itinerary.')}
              action={<Button variant="primary" icon="plus">{text('Tạo chuyến đi', 'Create trip')}</Button>}
            />
            <ErrorState onRetry={() => showToast(text('Đang thử lại...', 'Retrying...'), 'info')} />
          </div>
        </div>
      </div>
    </TooltipProvider>
  );
}

export default DesignSystemPlayground;
