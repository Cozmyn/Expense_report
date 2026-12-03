using Decont;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Decont.Tests;

internal static class OcrTestAccess
{
    internal static async Task Grant(Factory factory, string username = "alice")
    {
        using var scope = factory.Services.CreateScope();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<User>>();
        var user = await users.FindByNameAsync(username);
        Assert.NotNull(user);
        if (!await users.IsInRoleAsync(user!, OcrAccess.TrainerRole))
            Assert.True((await users.AddToRoleAsync(user!, OcrAccess.TrainerRole)).Succeeded);
    }
}
