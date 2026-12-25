document.addEventListener("click", async (event) => {
    if (!(event.target instanceof Element)) {
        return;
    }

    const button = event.target.closest(".follow-button");
    if (!button || button.disabled) {
        return;
    }

    event.preventDefault();
    const scrollPosition = window.scrollY;
    const control = button.closest(".follow-control");
    const errorMessage = control.querySelector(".follow-error");
    button.disabled = true;
    errorMessage.hidden = true;

    try {
        const response = await fetch(`/users/${encodeURIComponent(button.dataset.username)}/follow`, {
            method: "POST"
        });
        const result = await response.json().catch(() => ({}));

        if (!response.ok) {
            throw new Error(result.error || "Could not update follow status. Please try again.");
        }

        document.querySelectorAll(".follow-button").forEach((remainingButton) => {
            if (remainingButton.dataset.username === button.dataset.username)
            {
                remainingButton.setAttribute("aria-pressed", String(result.following));
                remainingButton.textContent = result.following ? "Following" : "Follow";
            }
        });

    } catch (error) {
        errorMessage.textContent = error.message || "Could not update follow status. Please try again.";
        errorMessage.hidden = false;
    } finally {
        button.disabled = false;
        if (scrollPosition > 0 && window.scrollY === 0) {
            window.scrollTo(0, scrollPosition);
        }
    }
});
