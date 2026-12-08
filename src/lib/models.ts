export type ModelOption = {
  id: string;
  label: string;
  vision: boolean; // şəkil qəbul edir?
};

export const MODELS: ModelOption[] = [
  {
    id: "baidu/ernie-5.5-flash-preview:free",
    label: "Baidu ERNIE 5.5 Flash",
    vision: false,
  },
  {
    id: "nvidia/nemotron-3.5-super-vl:free",
    label: "NVIDIA Nemotron 3.5 Super VL",
    vision: true,
  },
  {
    id: "cognitivecomputations/dolphin-mistral-24b-venice-edition",
    label: "Dolphin Mistral 24B Venice",
    vision: false,
  },
];

export const DEFAULT_MODEL_ID = "nvidia/nemotron-3.5-super-vl:free";

// Client-dən gələn dəyəri yoxlayır; siyahıda yoxdursa default qaytarır
export function resolveModel(id?: string): ModelOption {
  return MODELS.find((m) => m.id === id) ?? MODELS.find((m) => m.id === DEFAULT_MODEL_ID)!;
}