import { lazy, Suspense, useState, type ReactNode } from "react";
import {
  useGetProfileQuery,
  useGetRecipeQuery,
  useGetRecipesQuery,
  useRenameRecipeMutation,
  useSetFavoriteMutation,
  useSignInMutation,
  useSignOutMutation,
  type Recipe,
} from "./api";
import { navigate, useIsOnline, usePath } from "./browser";
import { clearCache, restoreCache } from "./persistCache";
import { store } from "./store";

const MealPlan = lazy(async () => {
  const page = await import("./MealPlan");
  // The saved meal plan was skipped at startup, before its endpoint existed
  restoreCache(store);
  return page;
});

function Link({ to, children }: { to: string; children: ReactNode }) {
  return (
    <a
      href={to}
      onClick={(event) => {
        event.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}

function SignIn() {
  const [signIn] = useSignInMutation();
  return (
    <main>
      <h1>Sign in</h1>
      {["Ana", "Ben"].map((name) => (
        <button
          key={name}
          onClick={async () => {
            await signIn(name).unwrap();
            clearCache(store);
          }}
        >
          Sign in as {name}
        </button>
      ))}
    </main>
  );
}

function RecipeList() {
  const { data: recipes, isError } = useGetRecipesQuery();
  if (!recipes) {
    return (
      <p>
        {isError ? "The list is not saved for offline use" : "Loading recipes"}
      </p>
    );
  }
  return (
    <ul>
      {recipes.map((recipe) => (
        <li key={recipe.id}>
          <Link to={`/recipes/${recipe.id}`}>{recipe.title}</Link>
          {recipe.favorite && " (favorite)"}
        </li>
      ))}
    </ul>
  );
}

function RecipeDetails({ recipe }: { recipe: Recipe }) {
  const [title, setTitle] = useState(recipe.title);
  const [rename, renameResult] = useRenameRecipeMutation();
  const [setFavorite, favoriteResult] = useSetFavoriteMutation();
  return (
    <article>
      <h1>{recipe.title}</h1>
      <button
        aria-pressed={recipe.favorite}
        onClick={() =>
          setFavorite({ id: recipe.id, favorite: !recipe.favorite })
        }
      >
        Favorite
      </button>
      <ul>
        {recipe.ingredients.map(({ amount, name }) => (
          <li key={name}>
            {amount} {name}
          </li>
        ))}
      </ul>
      <ol>
        {recipe.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void rename({ id: recipe.id, title });
        }}
      >
        <label>
          Title{" "}
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <button disabled={renameResult.isLoading}>Save title</button>
      </form>
      {(renameResult.isError || favoriteResult.isError) && (
        <p role="alert">Your change was not saved</p>
      )}
    </article>
  );
}

function RecipePage({ id }: { id: number }) {
  const { currentData: recipe, isError } = useGetRecipeQuery(id);
  if (!recipe) {
    return (
      <p>
        {isError
          ? "This recipe is not saved for offline use"
          : "Loading recipe"}
      </p>
    );
  }
  return <RecipeDetails key={id} recipe={recipe} />;
}

function Page() {
  const path = usePath();
  if (path === "/meal-plan") {
    return (
      <Suspense fallback={<p>Loading page</p>}>
        <MealPlan />
      </Suspense>
    );
  }
  const recipeId = path.match(/^\/recipes\/(\d+)$/)?.[1];
  return recipeId ? <RecipePage id={Number(recipeId)} /> : <RecipeList />;
}

export function App() {
  const { data: profile, isError } = useGetProfileQuery();
  const [signOut] = useSignOutMutation();
  const isOnline = useIsOnline();

  if (profile === undefined) {
    return (
      <p>
        {isError ? "Connect to the internet to sign in" : "Loading profile"}
      </p>
    );
  }
  if (profile === null) return <SignIn />;

  return (
    <>
      <header>
        <span>Signed in as {profile.name}</span> <Link to="/">Recipes</Link>{" "}
        <Link to="/meal-plan">Meal plan</Link>{" "}
        <button
          onClick={async () => {
            await signOut().unwrap();
            clearCache(store);
          }}
        >
          Sign out
        </button>
        {!isOnline && <p role="status">Offline: showing saved recipes</p>}
      </header>
      <main>
        <Page />
      </main>
    </>
  );
}
