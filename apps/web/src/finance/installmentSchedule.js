export function monthlyInstallments(amount, count, firstDue) {
 const cents=Math.round(Number(amount)*100),n=Number(count);
 if(!Number.isSafeInteger(cents)||cents<=0||!Number.isInteger(n)||n<1||n>120||!/^\d{4}-\d{2}-\d{2}$/.test(firstDue))throw new Error('Enter a purchase amount, 1–120 installments, and the first due date.');
 if(new Date(firstDue+'T00:00:00Z').toISOString().slice(0,10)!==firstDue)throw new Error('Choose a valid first installment due date.');
 const [year,month,day]=firstDue.split('-').map(Number),base=Math.floor(cents/n);
 if(base<1)throw new Error('Each installment must have at least 0.01 principal.');
 return Array.from({length:n},(_,i)=>{const date=new Date(Date.UTC(year,month-1+i,1)),last=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();date.setUTCDate(Math.min(day,last));return{dueOn:date.toISOString().slice(0,10),principal:((i===n-1?cents-base*(n-1):base)/100).toFixed(2),interest:'0.00',fees:'0.00'};});
}
