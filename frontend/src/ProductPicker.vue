<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'

const props = defineProps({ products: { type: Array, required: true }, items: { type: Map, required: true }, disabled: Boolean, loaded: Boolean })
const emit = defineEmits(['toggle'])
const search = ref('')
const applied = ref({ brands: [], categories: [] })
const draft = ref({ brands: [], categories: [] })
const open = ref(false)
const brandSearch = ref('')
const categorySearch = ref('')
const activeFacet = ref('')
const activeFacetSuggestion = ref(-1)
let facetPointerInside = false
const searchOpen = ref(false)
const activeSuggestion = ref(-1)
const productSearchField = ref(null)
let suggestionPointerInside = false

const textMatches = p => {
  const q = search.value.trim().toLocaleLowerCase()
  return !q || [p.id, p.name, p.brand, p.category, p.barcode].some(value => String(value || '').toLocaleLowerCase().includes(q))
}
const matches = (value, choices) => !choices.length || choices.includes(value)
const filtered = computed(() => props.products.filter(p => textMatches(p) && matches(p.brand, applied.value.brands) && matches(p.category, applied.value.categories)))
const suggestions = computed(() => {
  const q = search.value.trim().toLocaleLowerCase()
  if (!q) return []
  const values = new Set()
  for (const p of filtered.value) {
    for (const value of [p.name, p.id, p.barcode, p.brand, p.category]) {
      if (value && String(value).toLocaleLowerCase().includes(q)) values.add(String(value))
      if (values.size >= 8) return [...values]
    }
  }
  return [...values]
})
const showSuggestions = computed(() => searchOpen.value && suggestions.value.length > 0)
function chooseSuggestion(value) { search.value = value; searchOpen.value = false; activeSuggestion.value = -1; suggestionPointerInside = false }
function suggestionPointerDown(event) { suggestionPointerInside = true; if (event.pointerType === 'mouse') event.preventDefault() }
function suggestionPointerCancel() { suggestionPointerInside = false }
function searchBlur() { if (!suggestionPointerInside) searchOpen.value = false }
function outsidePointerDown(event) {
  if (!productSearchField.value?.contains(event.target)) { searchOpen.value = false; suggestionPointerInside = false }
  // Keep the list in place until click: collapsing on pointerdown would move a card
  // before the browser delivers its click, especially on touch screens.
  if (activeFacet.value && !event.target.closest?.('.facet-search')) facetPointerInside = true
}
function outsideClick(event) {
  if (!event.target.closest?.('.facet-search')) {
    const facet = activeFacet.value
    // Wait for the checkbox/label default action before moving the card list.
    setTimeout(() => { if (activeFacet.value === facet) activeFacet.value = ''; facetPointerInside = false }, 0)
  }
}
function facetFocusOut(event, facet) {
  if (!facetPointerInside && !event.currentTarget.contains(event.relatedTarget) && activeFacet.value === facet) activeFacet.value = ''
}
function facetPointerDown(event) { facetPointerInside = true; if (event.pointerType === 'mouse') event.preventDefault() }
function chooseFacetSuggestion(facet, value) {
  if (facet === 'brand') brandSearch.value = value
  else categorySearch.value = value
  activeFacet.value = ''; activeFacetSuggestion.value = -1; facetPointerInside = false
}
function facetKeydown(event, facet, entries) {
  if (event.isComposing || event.keyCode === 229) return
  const query = facet === 'brand' ? brandSearch.value : categorySearch.value
  if (event.key === 'Escape') { activeFacet.value = ''; activeFacetSuggestion.value = -1 }
  else if (query.trim() && entries.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
    event.preventDefault(); activeFacet.value = facet
    const step = event.key === 'ArrowDown' ? 1 : -1
    activeFacetSuggestion.value = (activeFacetSuggestion.value + step + entries.length) % entries.length
  } else if (event.key === 'Enter' && activeFacet.value === facet && query.trim() && activeFacetSuggestion.value >= 0) {
    event.preventDefault(); chooseFacetSuggestion(facet, entries[activeFacetSuggestion.value][0])
  }
}
onMounted(() => { document.addEventListener('pointerdown', outsidePointerDown); document.addEventListener('click', outsideClick) })
onUnmounted(() => { document.removeEventListener('pointerdown', outsidePointerDown); document.removeEventListener('click', outsideClick) })
function searchKeydown(event) {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key === 'Escape') { searchOpen.value = false; activeSuggestion.value = -1 }
  else if (event.key === 'ArrowDown' && suggestions.value.length) {
    event.preventDefault(); searchOpen.value = true; activeSuggestion.value = (activeSuggestion.value + 1) % suggestions.value.length
  } else if (event.key === 'ArrowUp' && suggestions.value.length) {
    event.preventDefault(); searchOpen.value = true; activeSuggestion.value = (activeSuggestion.value - 1 + suggestions.value.length) % suggestions.value.length
  } else if (event.key === 'Enter' && showSuggestions.value && activeSuggestion.value >= 0) {
    event.preventDefault(); chooseSuggestion(suggestions.value[activeSuggestion.value])
  }
}
function options(field, other, selection) {
  const counts = new Map()
  for (const p of props.products) {
    if (!p[field] || !textMatches(p) || !matches(p[other], selection)) continue
    counts.set(p[field], (counts.get(p[field]) || 0) + 1)
  }
  // Keep selected values visible when another facet excludes all of their products.
  for (const value of draft.value[field === 'brand' ? 'brands' : 'categories']) if (!counts.has(value)) counts.set(value, 0)
  return [...counts].sort(([a], [b]) => a.localeCompare(b))
}
const searchOptions = (entries, query) => {
  const q = query.trim().toLocaleLowerCase()
  return q ? entries.filter(([value]) => value.toLocaleLowerCase().includes(q)) : entries
}
const brands = computed(() => searchOptions(options('brand', 'category', draft.value.categories), brandSearch.value))
const categories = computed(() => searchOptions(options('category', 'brand', draft.value.brands), categorySearch.value))
function showFilters() {
  draft.value = { brands: [...applied.value.brands], categories: [...applied.value.categories] }
  brandSearch.value = ''
  categorySearch.value = ''
  activeFacet.value = ''; activeFacetSuggestion.value = -1; facetPointerInside = false
  open.value = true
}
function applyFilters() {
  applied.value = { brands: [...draft.value.brands], categories: [...draft.value.categories] }
}
function clearFilters() { draft.value = { brands: [], categories: [] }; brandSearch.value = ''; categorySearch.value = '' }
function selectVisible() { filtered.value.forEach(p => emit('toggle', p.id, true)) }
const selectedCount = computed(() => [...props.items.values()].filter(item => item && item.selected !== false).length)
function clearSelected() { for (const [id, item] of props.items) if (item && item.selected !== false) emit('toggle', id, false) }
</script>

<template>
  <div class="filters">
    <div ref="productSearchField" class="search product-search"><label for="product-search">搜尋商品</label><input id="product-search" v-model="search" type="search" role="combobox" autocomplete="off" aria-autocomplete="list" :aria-expanded="showSuggestions" :aria-controls="showSuggestions ? 'product-suggestions' : undefined" :aria-activedescendant="showSuggestions && activeSuggestion >= 0 ? `product-suggestion-${activeSuggestion}` : undefined" placeholder="名稱、編號、條碼、品牌或品類" @focus="searchOpen = true" @click="searchOpen = true" @input="searchOpen = true; activeSuggestion = -1" @keydown="searchKeydown" @blur="searchBlur"><div v-if="showSuggestions" id="product-suggestions" class="customer-options product-suggestions" role="listbox" aria-label="商品搜尋建議" @pointerdown="suggestionPointerDown" @pointercancel="suggestionPointerCancel"><button v-for="(value, index) in suggestions" :id="`product-suggestion-${index}`" :key="value" type="button" tabindex="-1" role="option" :aria-selected="index === activeSuggestion" :class="{ active: index === activeSuggestion }" @click="chooseSuggestion(value)">{{ value }}</button></div></div>
    <button class="secondary filter-trigger" type="button" @click="showFilters">篩選商品<span v-if="applied.brands.length || applied.categories.length">（{{ applied.brands.length + applied.categories.length }}）</span></button>
  </div>
  <q-dialog v-model="open" aria-labelledby="filter-heading" @hide="applyFilters">
    <q-card class="dialog filter-dialog">
      <q-card-section>
        <div class="filter-dialog-head"><div><h2 id="filter-heading">篩選商品</h2><p>選擇品牌和品類，關閉後更新商品清單。</p></div></div>
        <fieldset class="filter-facet"><legend>品牌</legend><div class="facet-search" @focusout="facetFocusOut($event, 'brand')"><input v-model="brandSearch" type="search" role="combobox" autocomplete="off" aria-autocomplete="list" aria-label="搜尋品牌" placeholder="搜尋品牌" :aria-expanded="activeFacet === 'brand' && !!brandSearch.trim() && !!brands.length" :aria-controls="activeFacet === 'brand' && brandSearch.trim() && brands.length ? 'brand-suggestions' : undefined" :aria-activedescendant="activeFacet === 'brand' && activeFacetSuggestion >= 0 && brandSearch.trim() && brands.length ? `brand-suggestion-${activeFacetSuggestion}` : undefined" @focus="activeFacet = 'brand'; activeFacetSuggestion = -1" @click="activeFacet = 'brand'" @input="activeFacet = 'brand'; activeFacetSuggestion = -1" @keydown="facetKeydown($event, 'brand', brands)"><div v-if="activeFacet === 'brand' && brandSearch.trim() && brands.length" id="brand-suggestions" class="customer-options facet-suggestions" role="listbox" aria-label="品牌搜尋建議" @pointerdown="facetPointerDown" @pointercancel="facetPointerInside = false"><button v-for="([value], index) in brands" :id="`brand-suggestion-${index}`" :key="value" type="button" tabindex="-1" role="option" :aria-selected="index === activeFacetSuggestion" :class="{ active: index === activeFacetSuggestion }" @click="chooseFacetSuggestion('brand', value)">{{ value }}</button></div></div><div class="facet-options"><label v-for="[value, count] in brands" :key="value" class="facet-option"><input v-model="draft.brands" type="checkbox" :value="value" :disabled="count === 0 && !draft.brands.includes(value)"><span>{{ value }}</span><span class="facet-count">{{ count }}</span></label><p v-if="!brands.length">沒有可選品牌</p></div></fieldset>
        <fieldset class="filter-facet"><legend>品類</legend><div class="facet-search" @focusout="facetFocusOut($event, 'category')"><input v-model="categorySearch" type="search" role="combobox" autocomplete="off" aria-autocomplete="list" aria-label="搜尋品類" placeholder="搜尋品類" :aria-expanded="activeFacet === 'category' && !!categorySearch.trim() && !!categories.length" :aria-controls="activeFacet === 'category' && categorySearch.trim() && categories.length ? 'category-suggestions' : undefined" :aria-activedescendant="activeFacet === 'category' && activeFacetSuggestion >= 0 && categorySearch.trim() && categories.length ? `category-suggestion-${activeFacetSuggestion}` : undefined" @focus="activeFacet = 'category'; activeFacetSuggestion = -1" @click="activeFacet = 'category'" @input="activeFacet = 'category'; activeFacetSuggestion = -1" @keydown="facetKeydown($event, 'category', categories)"><div v-if="activeFacet === 'category' && categorySearch.trim() && categories.length" id="category-suggestions" class="customer-options facet-suggestions" role="listbox" aria-label="品類搜尋建議" @pointerdown="facetPointerDown" @pointercancel="facetPointerInside = false"><button v-for="([value], index) in categories" :id="`category-suggestion-${index}`" :key="value" type="button" tabindex="-1" role="option" :aria-selected="index === activeFacetSuggestion" :class="{ active: index === activeFacetSuggestion }" @click="chooseFacetSuggestion('category', value)">{{ value }}</button></div></div><div class="facet-options"><label v-for="[value, count] in categories" :key="value" class="facet-option"><input v-model="draft.categories" type="checkbox" :value="value" :disabled="count === 0 && !draft.categories.includes(value)"><span>{{ value }}</span><span class="facet-count">{{ count }}</span></label><p v-if="!categories.length">沒有可選品類</p></div></fieldset>
      </q-card-section>
      <q-card-actions class="filter-dialog-actions" align="between"><button class="text-button" type="button" @click="clearFilters">清除篩選</button><button class="primary" type="button" @click="open = false">套用篩選</button></q-card-actions>
    </q-card>
  </q-dialog>
  <div class="list-head"><span>顯示 {{ filtered.length }} 項</span><div class="selection-actions"><button class="text-button" type="button" :disabled="disabled || !loaded || !filtered.length" @click="selectVisible">全選顯示</button><button class="text-button" type="button" :disabled="disabled || !selectedCount" @click="clearSelected">清除已選</button></div></div>
  <div class="product-list"><label v-for="p in filtered" :key="p.id" class="product"><input type="checkbox" :checked="!!items.get(p.id) && items.get(p.id).selected !== false" :aria-label="`選擇 ${p.name}，國際條碼 ${p.barcode || '無'}，商品識別 ${p.id}`" :disabled="disabled" @change="emit('toggle', p.id, $event.target.checked)"><span class="product-name">{{ p.name }}<small class="product-barcode">{{ p.barcode || '無國際條碼' }}</small></span></label><p v-if="loaded && !filtered.length" class="empty">找不到符合條件的商品。</p></div>
</template>
