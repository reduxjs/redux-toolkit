type StoredRecipe = {
  id: number;
  title: string;
  favorite: boolean;
  ingredients: { amount: string; name: string }[];
  steps: string[];
};

export type User = {
  id: number;
  name: string;
  recipes: StoredRecipe[];
  mealPlan: { day: string; recipe: string }[];
};

const makeUser = (id: number, name: string, titles: string[]): User => ({
  id,
  name,
  recipes: titles.map((title, index) => ({
    id: index + 1,
    title,
    favorite: false,
    ingredients: [
      { amount: "200 g", name: "flour" },
      { amount: "2", name: "eggs" },
    ],
    steps: ["Mix everything", "Bake for 30 minutes"],
  })),
  mealPlan: [
    { day: "Monday", recipe: titles[0] },
    { day: "Tuesday", recipe: titles[2] },
  ],
});

export const makeUsers = () => [
  makeUser(1, "Ana", ["Lemon cake", "Onion soup", "Rye bread", "Pea risotto"]),
  makeUser(2, "Ben", ["Fish tacos", "Bean chili", "Corn bread", "Plum tart"]),
];
