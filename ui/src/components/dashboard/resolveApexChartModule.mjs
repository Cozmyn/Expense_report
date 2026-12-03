// react-apexcharts 1.8 exports a CommonJS object with a default component.
// Vite production's lazy import can wrap that object in another default.
// Keep the official component; normalize only the module boundary.
export function resolveApexChartModule(module) {
  const exported = module?.default;
  const component = typeof exported === 'function' ? exported : exported?.default;
  if (typeof component !== 'function') {
    throw new TypeError('react-apexcharts did not export a React component');
  }
  return { default: component };
}
