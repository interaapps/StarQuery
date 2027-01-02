<script setup lang="ts">
defineProps<{ method: string }>()
</script>
<template>
  <span class="http-method" :data-method="method">{{ method }}</span>
</template>
<style>
.http-method {
  box-sizing: border-box;
  display: inline-block;
  flex: none;
  width: 54px;
  text-align: center;
  border-radius: 5px;
  font:
    700 10.5px/19px ui-monospace,
    monospace;
  letter-spacing: 0;
  color: var(--verb, inherit);
  background: color-mix(in srgb, currentColor 12%, transparent);
}
:is(.http-method, .http-route select)[data-method='GET'] {
  --verb: light-dark(#08744e, #61dcb0);
}
:is(.http-method, .http-route select)[data-method='POST'] {
  --verb: light-dark(#994807, #ffbd69);
}
:is(.http-method, .http-route select)[data-method='PUT'] {
  --verb: light-dark(#2951bc, #92baff);
}
:is(.http-method, .http-route select)[data-method='PATCH'] {
  --verb: light-dark(#7735b0, #cea1ff);
}
:is(.http-method, .http-route select)[data-method='DELETE'] {
  --verb: light-dark(#b32640, #ff899c);
}
:is(.http-method, .http-route select)[data-method='HEAD'] {
  --verb: light-dark(#08687e, #67d9eb);
}
:is(.http-method, .http-route select)[data-method='OPTIONS'] {
  --verb: light-dark(#535d72, #becae8);
}
</style>
