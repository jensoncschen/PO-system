<script setup>
defineProps({ message: { type: String, default: '' }, lineDisabled: { type: Boolean, default: false }, adminMode: { type: Boolean, default: false } })
defineEmits(['line', 'admin', 'back'])
</script>

<template>
  <main class="login-home">
    <section class="panel login-card" aria-labelledby="login-title">
      <p class="eyebrow">PO SYSTEM</p>
      <h1 id="login-title">PO 訂單系統</h1>
      <p class="login-subtitle">{{ adminMode ? '後台登入' : '請選擇登入方式' }}</p>
      <p class="login-description">{{ adminMode ? '請使用已開通的 Google 帳號登入後台。' : '登入後即可使用下單功能。' }}<br>未開通帳號請聯絡管理者。</p>
      <div class="login-options">
        <slot name="google" />
        <button v-if="!adminMode" class="line-login" type="button" :disabled="lineDisabled" @click="$emit('line')">使用 LINE 登入</button>
      </div>
      <button v-if="!adminMode" class="login-other" type="button" @click="$emit('admin')">後台登入</button>
      <button v-else class="login-other" type="button" @click="$emit('back')">返回登入首頁</button>
      <p v-if="message" class="error" role="alert">{{ message }}</p>
      <p class="login-footnote">本系統僅限已開通帳號使用<br>若無法登入，請聯絡管理者</p>
    </section>
  </main>
</template>
