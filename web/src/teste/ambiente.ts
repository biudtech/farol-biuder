// O que o jsdom não tem e os componentes do DS 1.0 usam: o Tooltip (Radix, posicionado pelo
// floating-ui) observa o tamanho do gatilho com o ResizeObserver. No navegador ele existe; aqui um
// observador que não observa nada basta, porque o teste não mede layout.
if (typeof window !== 'undefined' && typeof window.ResizeObserver === 'undefined') {
  class ObservadorParado {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
  window.ResizeObserver = ObservadorParado;
  globalThis.ResizeObserver = ObservadorParado;
}
