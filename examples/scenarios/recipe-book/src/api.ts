import type { ThunkAction, UnknownAction } from "@reduxjs/toolkit";
import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";
import * as v from "valibot";

export type Profile = { id: number; name: string };

export type RecipeSummary = { id: number; title: string; favorite: boolean };

const recipeSchema = v.object({
  id: v.number(),
  title: v.string(),
  favorite: v.boolean(),
  ingredients: v.array(v.object({ amount: v.string(), name: v.string() })),
  steps: v.array(v.string()),
});

export type Recipe = v.InferOutput<typeof recipeSchema>;

export const api = createApi({
  baseQuery: fetchBaseQuery({ baseUrl: "/api/" }),
  tagTypes: ["Recipe"],
  keepUnusedDataFor: Infinity,
  refetchOnMountOrArgChange: 30,
  refetchOnReconnect: true,
  endpoints: (build) => ({
    getProfile: build.query<Profile | null, void>({ query: () => "profile" }),
    getRecipes: build.query<RecipeSummary[], void>({ query: () => "recipes" }),
    getRecipe: build.query<Recipe, number>({
      query: (id) => `recipes/${id}`,
      responseSchema: recipeSchema,
      providesTags: (_result, _error, id) => [{ type: "Recipe", id }],
    }),
    renameRecipe: build.mutation<Recipe, { id: number; title: string }>({
      query: ({ id, title }) => ({
        url: `recipes/${id}`,
        method: "PATCH",
        body: { title },
      }),
      async onQueryStarted(_arg, { dispatch, getState, queryFulfilled }) {
        try {
          const { data: recipe } = await queryFulfilled;
          dispatch(updateList(getState, recipe));
        } catch {
          // The component shows the error
        }
      },
      invalidatesTags: (_result, error, { id }) =>
        error ? [] : [{ type: "Recipe", id }],
    }),
    setFavorite: build.mutation<Recipe, { id: number; favorite: boolean }>({
      query: ({ id, favorite }) => ({
        url: `recipes/${id}`,
        method: "PATCH",
        body: { favorite },
      }),
      async onQueryStarted(
        { id, favorite },
        { dispatch, getState, queryFulfilled },
      ) {
        const patch = dispatch(
          api.util.updateQueryData("getRecipe", id, (draft) => {
            draft.favorite = favorite;
          }),
        );
        try {
          const { data: recipe } = await queryFulfilled;
          dispatch(updateList(getState, recipe));
        } catch {
          patch.undo();
        }
      },
      invalidatesTags: (_result, error, { id }) =>
        error ? [] : [{ type: "Recipe", id }],
    }),
    signIn: build.mutation<Profile, string>({
      query: (name) => ({ url: "sign-in", method: "POST", body: { name } }),
    }),
    signOut: build.mutation<null, void>({
      query: () => ({ url: "sign-out", method: "POST" }),
    }),
  }),
});

/**
 * Writes an edited recipe into the list. Invalidating the list instead would
 * remove it from the cache while no component reads it, and the offline copy
 * would then be missing or out of date.
 */
const updateList =
  (
    getState: () => unknown,
    { id, title, favorite }: Recipe,
  ): ThunkAction<void, unknown, unknown, UnknownAction> =>
  (dispatch) => {
    const state = getState() as Parameters<
      ReturnType<typeof api.endpoints.getRecipes.select>
    >[0];
    const { data: list } = api.endpoints.getRecipes.select()(state);
    if (!list) return;
    // This also updates the timestamp, so other tabs accept the new list
    dispatch(
      api.util.upsertQueryEntries([
        {
          endpointName: "getRecipes",
          arg: undefined,
          value: list.map((entry) =>
            entry.id === id ? { id, title, favorite } : entry,
          ),
        },
      ]),
    );
  };

export const {
  useGetProfileQuery,
  useGetRecipesQuery,
  useGetRecipeQuery,
  useRenameRecipeMutation,
  useSetFavoriteMutation,
  useSignInMutation,
  useSignOutMutation,
} = api;
