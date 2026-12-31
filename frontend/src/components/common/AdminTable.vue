<template>
  <div class="w-full">
    <!-- 桌面端表格 -->
    <div class="hidden md:block flex-1 overflow-auto">
      <table class="min-w-full divide-y divide-gray-200 dark:divide-gray-700 table-fixed">
        <thead class="bg-gray-50 dark:bg-gray-700">
          <tr v-for="headerGroup in table.getHeaderGroups()" :key="headerGroup.id">
            <th
              v-for="header in headerGroup.headers"
              :key="header.id"
              scope="col"
              class="px-3 py-3 text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider"
              :class="[props.columnClasses[header.column.id] || 'text-left']"
            >
              <div v-if="!header.isPlaceholder" :class="getSortHeaderClass(header.column)" @click="handleSort(header.column)">
                <FlexRender :render="header.column.columnDef.header" :props="header.getContext()" />
                <!-- 排序指示器 -->
                <span v-if="header.column.getCanSort()" class="ml-1 text-xs">
                  <span v-if="header.column.getIsSorted() === 'asc'" class="text-blue-600 dark:text-blue-400">↑</span>
                  <span v-else-if="header.column.getIsSorted() === 'desc'" class="text-blue-600 dark:text-blue-400">↓</span>
                  <span v-else class="text-gray-400 opacity-50">↕</span>
                </span>
              </div>
            </th>
          </tr>
        </thead>
        <tbody class="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700" :aria-busy="props.loading ? 'true' : undefined">
          <!-- 加载中且无数据：骨架行，不闪假空状态 -->
          <template v-if="props.loading && props.data.length === 0">
            <tr v-for="n in 5" :key="`skeleton-${n}`" aria-hidden="true">
              <td v-for="col in table.getAllColumns()" :key="col.id" class="px-3 py-4">
                <span class="cp-skeleton block" style="height:16px"></span>
              </td>
            </tr>
          </template>
          <!-- 加载失败且无数据：错误态 + 重试，与真空区分 -->
          <tr v-else-if="props.error && props.data.length === 0">
            <td class="px-3 py-8 text-sm text-center" :colspan="table.getAllColumns().length">
              <p class="text-red-500 dark:text-red-400">{{ props.error }}</p>
              <button type="button" class="cp-table-retry" @click="emit('retry')">{{ t("common.retry") }}</button>
            </td>
          </tr>
          <tr v-else-if="props.data.length === 0">
            <td class="px-3 py-4 text-sm text-gray-500 dark:text-gray-400 text-center" :colspan="table.getAllColumns().length">
              {{ props.emptyText }}
            </td>
          </tr>
          <tr v-for="row in table.getRowModel().rows" :key="row.id" class="hover:bg-gray-50 dark:hover:bg-gray-700">
            <td
              v-for="cell in row.getVisibleCells()"
              :key="cell.id"
              class="px-3 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-gray-100"
              :class="props.columnClasses[cell.column.id]"
            >
              <FlexRender :render="cell.column.columnDef.cell" :props="cell.getContext()" />
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 移动端插槽 -->
    <div class="md:hidden flex-1 overflow-auto" :aria-busy="props.loading ? 'true' : undefined">
      <div v-if="props.loading && props.data.length === 0" class="p-4 grid gap-3" aria-hidden="true">
        <span v-for="n in 4" :key="`m-skeleton-${n}`" class="cp-skeleton block" style="height:64px"></span>
      </div>
      <div v-else-if="props.error && props.data.length === 0" class="text-center py-8">
        <p class="text-sm text-red-500 dark:text-red-400">{{ props.error }}</p>
        <button type="button" class="cp-table-retry" @click="emit('retry')">{{ t("common.retry") }}</button>
      </div>
      <template v-else>
        <div v-if="props.data.length === 0" class="text-center py-8 text-gray-500 dark:text-gray-400">
          {{ props.emptyText }}
        </div>
        <slot name="mobile" :data="props.data" />
      </template>
    </div>
  </div>
</template>

<script setup>
import { computed, h } from "vue";
import { useI18n } from "vue-i18n";

const { t } = useI18n();
import { useVueTable, getCoreRowModel, getSortedRowModel, FlexRender, createColumnHelper } from "@tanstack/vue-table";

const props = defineProps({
  data: {
    type: Array,
    required: true,
  },
  columns: {
    type: Array,
    required: true,
  },
  columnClasses: {
    type: Object,
    default: () => ({}),
  },
  emptyText: {
    type: String,
    default: "暂无数据",
  },
  // 加载中：无数据时显骨架而非 emptyText（默认 false，不影响既有调用方）
  loading: {
    type: Boolean,
    default: false,
  },
  // 加载失败信息：无数据时显错误态 + 重试按钮（默认空，不影响既有调用方）
  error: {
    type: String,
    default: "",
  },
  manualSorting: {
    type: Boolean,
    default: false,
  },
  sorting: {
    type: Array,
    default: () => [],
  },
  // 新增：选择相关配置
  selectable: {
    type: Boolean,
    default: false,
  },
  selectedItems: {
    type: Array,
    default: () => [],
  },
  // 新增：行标识字段
  rowIdField: {
    type: String,
    default: "id",
  },
});

const emit = defineEmits(["sort-change", "selection-change", "retry"]);

// 创建列定义助手
const columnHelper = createColumnHelper();

// 将简化配置转换为TanStack列定义
const tanstackColumns = computed(() => {
  const columns = [];

  // 如果启用选择，添加选择列
  if (props.selectable) {
    columns.push(
      columnHelper.display({
        id: "select",
        header: () =>
          h("input", {
            type: "checkbox",
            checked: props.data.length > 0 && (props.selectedItems || []).length === props.data.length,
            onClick: () => emit("selection-change", { type: "toggle-all" }),
            class: "h-4 w-4 text-primary-600 focus:ring-primary-500 border-gray-300 rounded cursor-pointer",
          }),
        cell: ({ row }) =>
          h("input", {
            type: "checkbox",
            checked: (props.selectedItems || []).includes(row.original[props.rowIdField]),
            onClick: () =>
              emit("selection-change", {
                type: "toggle-item",
                id: row.original[props.rowIdField],
                item: row.original,
              }),
            class: "h-4 w-4 text-primary-600 focus:ring-primary-500 border-gray-300 rounded cursor-pointer",
          }),
        enableSorting: false,
      })
    );
  }

  // 处理业务列
  props.columns.forEach((col) => {
    if (col.type === "accessor") {
      // 简单字段列
      const columnDef = {
        id: col.key,
        header: col.header,
        cell: ({ getValue, row }) => {
          if (col.render) {
            return col.render(getValue(), row.original);
          }
          return getValue();
        },
        enableSorting: col.sortable !== false,
      };

      // 添加自定义排序函数支持
      if (col.sortingFn) {
        columnDef.sortingFn = col.sortingFn;
      }

      columns.push(columnHelper.accessor(col.key, columnDef));
    } else if (col.type === "display") {
      // 自定义显示列
      const columnDef = {
        id: col.key,
        header: col.header,
        cell: ({ row }) => {
          if (col.render) {
            return col.render(row.original);
          }
          return "";
        },
        enableSorting: col.sortable === true,
      };

      // 添加自定义排序函数支持
      if (col.sortingFn) {
        columnDef.sortingFn = col.sortingFn;
      }

      columns.push(columnHelper.display(columnDef));
    }
  });

  return columns;
});

// 创建TanStack表格实例
const table = useVueTable({
  get data() {
    return props.data;
  },
  get columns() {
    return tanstackColumns.value;
  },
  getCoreRowModel: getCoreRowModel(),
  getSortedRowModel: getSortedRowModel(),
  // 移除客户端过滤，因为我们使用服务端搜索
  manualSorting: props.manualSorting,
  manualFiltering: true, // 明确声明使用手动过滤（服务端搜索）
  ...(props.manualSorting && {
    state: {
      get sorting() {
        return props.sorting || [];
      },
    },
    onSortingChange: (updater) => {
      const newSorting = typeof updater === "function" ? updater(props.sorting || []) : updater;
      emit("sort-change", newSorting);
    },
  }),
  enableSorting: true,
  enableMultiSort: true,
});

// 工具函数
const getSortHeaderClass = (column) => {
  const baseClass = column.getCanSort()
    ? "cursor-pointer select-none flex items-center hover:text-gray-700 dark:hover:text-gray-200 transition-colors"
    : "flex items-center";

  // 根据 columnClasses 中的对齐设置，添加对应的 justify 类
  const columnClass = props.columnClasses[column.id] || "";
  let justifyClass = "";
  if (columnClass.includes("text-center")) {
    justifyClass = "justify-center";
  } else if (columnClass.includes("text-right")) {
    justifyClass = "justify-end";
  }

  return `${baseClass} ${justifyClass}`.trim();
};

const handleSort = (column) => {
  if (column.getCanSort()) {
    column.toggleSorting();
  }
};
</script>

<style scoped>
.cp-table-retry{
  margin-top:.7rem;padding:.45rem 1.3rem;border-radius:999px;cursor:pointer;
  border:1px solid color-mix(in srgb,var(--cp-border) 85%,transparent);
  background:linear-gradient(160deg,color-mix(in srgb,var(--cp-glow-a) 38%,transparent),color-mix(in srgb,var(--cp-surface) 85%,transparent));
  color:var(--cp-text);font-size:.85rem;font-weight:650;
  transition:background-color var(--cp-dur-fast,.2s) var(--cp-ease,ease),transform var(--cp-dur-fast,.2s) var(--cp-ease,ease);
}
.cp-table-retry:hover{transform:translateY(-1px)}
.cp-table-retry:active{transform:scale(.97)}
</style>
