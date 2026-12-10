// MAIN.EXE DS:a59e. Legacy rectangles are inclusive; order matters where hitboxes overlap.
export const PORT_COMMANDS = [
  { name: "info",       key: 0x2f, left: 618, top: 72,  right: 639, bottom: 152 },
  { name: "management", key: 0x2a, left: 618, top: 152, right: 639, bottom: 232 },
  { name: "orders",     key: 0x2b, left: 618, top: 232, right: 639, bottom: 312 },
  { name: "navigation", key: 0x3d, left: 618, top: 312, right: 639, bottom: 392 },
] as const;
