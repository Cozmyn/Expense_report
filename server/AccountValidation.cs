using Microsoft.AspNetCore.Identity;

namespace Decont;

// Public-facing labels only. Never return raw Identity descriptions/codes,
// passwords, account values, or persistence exception details to the browser.
public static class AccountValidation
{
    public static void RequireIdentity(IdentityResult result, string passwordField = "password")
    {
        if (result.Succeeded) return;
        var errors = result.Errors.Select(e => e.Code).ToHashSet(StringComparer.Ordinal);
        if (errors.Contains("PasswordMismatch"))
            throw new DomainException("current_password", "Parola actuală este incorectă.", "Current password is incorrect.");
        if (errors.Contains("DuplicateUserName"))
            throw new DomainException("user_identifier", "Cod Worker / utilizator: există deja un cont cu acest cod.", "Worker code / username: an account already uses this code.");
        if (errors.Contains("InvalidUserName"))
            throw new DomainException("user_identifier", "Cod Worker / utilizator: folosește un cod valid, fără spații.", "Worker code / username: enter a valid code without spaces.");
        if (errors.Contains("DuplicateEmail"))
            throw new DomainException("user_email", "E-mail: adresa este deja folosită de alt cont.", "Email: this address is already used by another account.");
        if (errors.Contains("InvalidEmail"))
            throw new DomainException("user_email", "E-mail: introdu o adresă validă.", "Email: enter a valid address.");
        // Recovery links must not disclose whether the password was checked
        // before or after a token was rejected.
        if (errors.Contains("InvalidToken"))
            throw new DomainException("reset", "Linkul de resetare este invalid sau a expirat.", "The reset link is invalid or expired.");
        var ro = new List<string>();
        var en = new List<string>();
        if (errors.Contains("PasswordTooShort")) { ro.Add("minimum 8 caractere"); en.Add("at least 8 characters"); }
        if (errors.Contains("PasswordRequiresUpper")) { ro.Add("o literă mare"); en.Add("an uppercase letter"); }
        if (errors.Contains("PasswordRequiresLower")) { ro.Add("o literă mică"); en.Add("a lowercase letter"); }
        if (errors.Contains("PasswordRequiresDigit")) { ro.Add("o cifră"); en.Add("a digit"); }
        if (errors.Contains("PasswordRequiresNonAlphanumeric")) { ro.Add("un simbol"); en.Add("a symbol"); }
        if (ro.Count > 0)
            throw new DomainException(passwordField, "Parolă: lipsește " + string.Join(", ", ro) + ".", "Password: missing " + string.Join(", ", en) + ".");
        throw new DomainException("identity", "Contul nu a putut fi salvat. Verifică datele și reîncearcă.", "The account could not be saved. Check the details and try again.");
    }
}
