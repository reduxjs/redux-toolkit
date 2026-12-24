import { useGetMealPlanQuery } from "./mealPlanApi";

export default function MealPlan() {
  const { data: plan, isError } = useGetMealPlanQuery();
  if (!plan) {
    return (
      <p>
        {isError
          ? "The meal plan is not saved for offline use"
          : "Loading meal plan"}
      </p>
    );
  }
  return (
    <ul>
      {plan.map(({ day, recipe }) => (
        <li key={day}>
          {day}: {recipe}
        </li>
      ))}
    </ul>
  );
}
