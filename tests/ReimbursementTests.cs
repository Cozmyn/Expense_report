using System.Text;
using Decont;
using Xunit;

namespace Decont.Tests;

public class ReimbursementTests
{
    [Theory]
    [InlineData("RO49 AAAA 1B31 0075 9384 0000",true)]
    [InlineData("RO48 AAAA 1B31 0075 9384 0000",false)]
    [InlineData("DE89370400440532013000",false)]
    public void RomanianIbanChecksum(string iban,bool expected)
        => Assert.Equal(expected,Reimbursements.ValidIban(iban));

    static string Debit()
    {
        for(var check=1;check<=98;check++)
        {
            var iban="RO"+check.ToString("00")+"INGB0000000000000000";
            if(Reimbursements.ValidIban(iban))return iban;
        }
        throw new InvalidOperationException("Synthetic IBAN checksum not found");
    }

    [Fact]
    public void Mt100HeaderAndOrdersHaveExactTotalsAndCount()
    {
        var lot=Guid.Parse("00112233-4455-6677-8899-aabbccddeeff");
        var entries=new[]{
            (new PaymentRecipient("Test Ștefan","RO49AAAA1B31007593840000"),12345L,"ER-TEST-1"),
            (new PaymentRecipient("Test Ana","RO49AAAA1B31007593840000"),55L,"ER-TEST-2")
        };
        var file=Encoding.ASCII.GetString(Reimbursements.RenderMt100(lot,new(2026,12,3),Debit(),"Test company",entries));
        Assert.StartsWith(":01:0011223344556677\r\n:02:124.00\r\n:03:2\r\n:05:Test company\r\n",file);
        Assert.Contains(":32A:261203RON123.45\r\n:50:Test company\r\n:52D:/D/"+Debit()+"\r\n",file);
        Assert.Contains(":59:/RO49AAAA1B31007593840000\r\nTest Stefan\r\n",file);
        Assert.Contains(":32A:261203RON0.55\r\n",file);
        Assert.Equal(2,file.Split("\r\n").Count(x=>x.StartsWith(":20:")));
        Assert.Equal(file,Encoding.ASCII.GetString(Reimbursements.RenderMt100(lot,new(2026,12,3),Debit(),"Test company",entries)));
    }

    [Fact]
    public void BankExportRejectsMalformedAndNonpositivePayments()
    {
        Assert.Throws<DomainException>(()=>Reimbursements.RenderMt100(Guid.NewGuid(),new(2026,12,3),Debit(),"Test company",new[]{
            (new PaymentRecipient("Invalid","RO48AAAA1B31007593840000"),100L,"ER-TEST")}));
        Assert.Throws<DomainException>(()=>Reimbursements.RenderMt100(Guid.NewGuid(),new(2026,12,3),Debit(),"Test company",new[]{
            (new PaymentRecipient("Valid","RO49AAAA1B31007593840000"),0L,"ER-TEST")}));
    }
}
