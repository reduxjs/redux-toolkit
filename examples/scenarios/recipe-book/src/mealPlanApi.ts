import { api } from "./api";

export type MealPlan = { day: string; recipe: string }[];

export const mealPlanApi = api.injectEndpoints({
  endpoints: (build) => ({
    getMealPlan: build.query<MealPlan, void>({ query: () => "meal-plan" }),
  }),
});

export const { useGetMealPlanQuery } = mealPlanApi;
