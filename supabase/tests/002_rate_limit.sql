begin;
select plan(6);

set local role service_role;
select is(public.rate_limit_hit('k', 3, 60), true, 'hit 1 allowed');
select is(public.rate_limit_hit('k', 3, 60), true, 'hit 2 allowed');
select is(public.rate_limit_hit('k', 3, 60), true, 'hit 3 allowed');
select is(public.rate_limit_hit('k', 3, 60), false, 'hit 4 blocked');
select is(public.rate_limit_hit('other', 3, 60), true, 'different key allowed');
reset role;

set local role authenticated;
select throws_ok($$select public.rate_limit_hit('k', 3, 60)$$, '42501', null, 'authenticated cannot call rate_limit_hit');
reset role;

select * from finish();
rollback;
